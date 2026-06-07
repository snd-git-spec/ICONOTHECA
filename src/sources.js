'use strict';

const crypto = require('crypto');
var mosaicContentFilter = require('./mosaic-content-filter');

/**
 * Lightweight map-title guard for museum API fetchers that lack their own row filter.
 * Only checks the item title; keep fast — called once per result row when mosaicBatch=true.
 */
var _mosaicBatchMapTitleRe = /\b(maps?|chart\s+of|atlas|cartograph|portolan|mappa\s*mundi|planisphere|topograph|geograph|chorograph|cosmograph|orbis\s+terrarum|star\s+chart|sky\s+(?:map|chart)|mappemonde|star\s+atlas|nautical\s+chart|sea\s+chart|plan\s+of\s+\w+|plan\s+de\b|plan\s+du\b|plan\s+des\b|celestial\s+(?:map|chart)|constellation\s+(?:map|chart)|astronomical\s+(?:map|chart)|\bkaart\b|\bkaert\b|\bkarte\b|\bcarte\b|\bcharte\b|\bpianta\b|plano\s+de\b|grundri[sß]+)\b/i;
function mosaicBatchMapTitle(title) {
  return _mosaicBatchMapTitleRe.test(String(title || ''));
}

/** Uniform [0, maxExclusive) — crypto when available so API offsets aren’t tied to Math.random’s PRNG. */
function randomIntBelow(maxExclusive) {
  if (maxExclusive <= 0) return 0;
  if (typeof crypto.randomInt === 'function') {
    try {
      return crypto.randomInt(0, maxExclusive);
    } catch (e) {}
  }
  return Math.floor(Math.random() * maxExclusive);
}

/** Uniform [0, n] inclusive */
function randomInt0Through(nInclusive) {
  if (nInclusive < 0) return 0;
  return randomIntBelow(nInclusive + 1);
}

var iiifImage2FullDefaultJpeg = require('./sources/iiif-presets').iiifImage2FullDefaultJpeg;
var tepapaThemeEntry = require('./config/tepapa-theme-entry-points');

// ── Wikimedia rate-limiter ────────────────────────────────────────────────────
// Previously: strictly one fetch every 800ms. Multi-theme × all sources queued *thousands* of wiki
// calls; `timedQueryInstrumented` in search.js starts its timeout when the task *enters* the queue, so
// jobs #50–#500 hit the timer before HTTP ever started → [] for almost every Wikimedia query (1 Commons
// image in the grid). Use a small parallel pool + short stagger so the queue drains before timeouts fire.
var _wikiQueue = [];
var _wikiActive = 0;
/** After a 429 / "too many requests" body, pause *all* Commons API traffic briefly so Discover does not
 *  spin 8000 empty timedQueries (user: zero grid). Parallelism must stay low — WMF rate-limits aggressively. */
var _wikiCooldownUntil = 0;
/** Mosaic uses mosaicFetchWikimedia semaphore. Discover: 5 parallel + ~260ms stagger — queue drain vs WMF throttle. */
var WIKI_MAX_PARALLEL = 5;
var WIKI_STAGGER_MS = 260;
function wikiMarkThrottle(ms) {
  var add = typeof ms === 'number' && ms > 0 ? ms : 5000;
  _wikiCooldownUntil = Math.max(_wikiCooldownUntil, Date.now() + add);
}
function wikiRateLimit(fn) {
  return new Promise(function(resolve, reject) {
    _wikiQueue.push({ fn: fn, resolve: resolve, reject: reject });
    _wikiPump();
  });
}
function _wikiPump() {
  var now = Date.now();
  if (now < _wikiCooldownUntil) {
    setTimeout(_wikiPump, Math.min(20000, _wikiCooldownUntil - now + 20));
    return;
  }
  while (_wikiActive < WIKI_MAX_PARALLEL && _wikiQueue.length) {
    _wikiActive++;
    var job = _wikiQueue.shift();
    job.fn().then(job.resolve, job.reject).finally(function() {
      _wikiActive--;
      setTimeout(_wikiPump, WIKI_STAGGER_MS);
    });
  }
}

// Smithsonian DEMO_KEY is aggressively rate-limited; serialize + backoff to reduce 429 empty grids.
var _siQueue = [];
var _siActive = 0;
var SI_MAX_PARALLEL = 1;
/**
 * Adaptive stagger for the SI serial queue. Starts at 800ms; bleeds down toward 800ms on consecutive
 * successes, ratchets up on 429 (capped at 4000ms). This replaces the fixed 2600ms stagger and
 * reduces wall time in the no-rate-limit case by ~65%.
 */
var _siStaggerMs = 800;
var SI_STAGGER_MIN = 800;
var SI_STAGGER_MAX = 4000;
function _siOnSuccess() {
  // Bleed 10% toward the minimum per successful call
  _siStaggerMs = Math.max(SI_STAGGER_MIN, Math.round(_siStaggerMs * 0.9));
}
function _siOn429() {
  // Double stagger on 429, cap at max
  _siStaggerMs = Math.min(SI_STAGGER_MAX, _siStaggerMs * 2);
}
/** After sustained 429, pause the whole SI queue so concurrent search tasks do not hammer the API. */
var _siCooldownUntil = 0;
function siCooldownWait() {
  var w = _siCooldownUntil - Date.now();
  if (w <= 0) return Promise.resolve();
  return new Promise(function(r) { setTimeout(r, Math.min(w, 90000)); });
}
function siRateLimit(fn) {
  return new Promise(function(resolve, reject) {
    _siQueue.push({ fn: fn, resolve: resolve, reject: reject });
    _siPump();
  });
}
function _siPump() {
  while (_siActive < SI_MAX_PARALLEL && _siQueue.length) {
    _siActive++;
    var job = _siQueue.shift();
    job.fn().then(
      function(v) { _siOnSuccess(); job.resolve(v); },
      function(e) { job.reject(e); }
    ).finally(function() {
      _siActive--;
      setTimeout(_siPump, _siStaggerMs);
    });
  }
}

/** Trim / cap Europeana Lucene query strings — empty or overlong queries yield HTTP 400. */
function normalizeEuropeanaQuery(term) {
  var q = String(term || '').replace(/[\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return '';
  if (q.length > 400) q = q.slice(0, 400).trim();
  return q;
}

function shortenEuropeanaQuery(q, maxWords) {
  var w = q.split(/\s+/).filter(Boolean);
  var m = typeof maxWords === 'number' ? maxWords : 6;
  if (w.length <= m) return q;
  return w.slice(0, m).join(' ');
}

// Avoid repeating query shapes that Europeana rejects (HTTP 400/422).
var _euBadQueryUntil = Object.create(null);
function markEuropeanaBadQuery(q, ttlMs) {
  var k = String(q || '').trim().toLowerCase();
  if (!k) return;
  _euBadQueryUntil[k] = Date.now() + (ttlMs || 120000);
}
function europeanaQueryIsBad(q) {
  var k = String(q || '').trim().toLowerCase();
  if (!k) return false;
  var until = _euBadQueryUntil[k] || 0;
  if (until && Date.now() < until) return true;
  if (until) delete _euBadQueryUntil[k];
  return false;
}

/**
 * Europeana Record API JSON — tolerates HTML error bodies, `{ success: false }`, and HTTP 4xx.
 * @returns {{ httpOk: boolean, items: object[] }}
 */
async function fetchEuropeanaSearchJson(url, timeoutMs, extraSignal) {
  var ms = timeoutMs == null ? HTTP_MS : timeoutMs;
  var r = await fetchWithTimeout(url, ms, undefined, undefined, extraSignal);
  var data = null;
  try {
    data = await r.json();
  } catch (e) {
    return { httpOk: false, status: r && r.status, items: [] };
  }
  if (!r.ok) return { httpOk: false, status: r.status, items: [], raw: data };
  if (data && data.success === false) return { httpOk: false, status: r.status, items: [], raw: data };
  var items = data && data.items;
  if (!items || !items.length) return { httpOk: true, status: r.status, items: [] };
  return { httpOk: true, status: r.status, items: items };
}

var HTTP_BROWSER_UA = 'Mozilla/5.0 (compatible; ICONOTHICA/1.0; +https://www.artic.edu/open-access/public-api)';
var JSON_ACCEPT = { Accept: 'application/json', 'User-Agent': HTTP_BROWSER_UA };
/** Gallica SRU returns XML; without a browser-like UA the host often responds 403. */
var GALLICA_SRU_HEADERS = {
  Accept: 'application/xml, text/xml;q=0.9, */*;q=0.8',
  'User-Agent': HTTP_BROWSER_UA,
  Referer: 'https://gallica.bnf.fr/',
};
var BROOKLYN_API_HEADERS = Object.assign({}, JSON_ACCEPT, {
  Referer: 'https://www.brooklynmuseum.org/opencollection/',
  Accept: 'application/json, text/plain, */*',
});
// Art Institute Cloudflare sometimes returns 403 without a browser-like Referer on busy multi-source runs.
var CHICAGO_HEADERS = Object.assign({}, JSON_ACCEPT, { Referer: 'https://www.artic.edu/' });

function shuffle(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function cleanWikiMeta(str) {
  if (!str) return '';
  var cut = str.search(/<(div|table|p|ul|ol)\b/i);
  if (cut > 0) str = str.slice(0, cut);
  str = str.replace(/<[^>]+>/g, '');
  str = str.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
           .replace(/&quot;/g, '"').replace(/&#(\d+);/g, function(_, n){ return String.fromCharCode(+n); })
           .replace(/&nbsp;/g, ' ');
  return str.replace(/\s+/g, ' ').trim();
}

// Node 22 native fetch — no proxy wrapper needed for server-side API calls
var _apiDebugSink = null;
function setApiDebugSink(fn) {
  _apiDebugSink = typeof fn === 'function' ? fn : null;
}
function clearApiDebugSink() {
  _apiDebugSink = null;
}

// ── Search-run abort (set by search/index.js) ────────────────────────────────
var _searchAbortSignal = null;
function setSearchAbortSignal(sig) {
  _searchAbortSignal = sig || null;
}

function _combinedFetchSignal(ms, extraSignal) {
  var timeoutSignal = AbortSignal.timeout(ms);
  if (!extraSignal) return timeoutSignal;
  // Node 22 supports AbortSignal.any(); fall back to the extra signal if not present.
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([timeoutSignal, extraSignal]);
  return extraSignal;
}

// ── Host-level concurrency caps ───────────────────────────────────────────────
// Global search concurrency can be high (e.g. ultraFocus multi-archive). Without per-host caps, we
// self-inflict 429/403 storms that destroy diversity and waste the wall-clock.
var _hostQueues = Object.create(null);
var _hostActive = Object.create(null);
var HOST_MAX_PARALLEL = {
  'api.si.edu': 1,
  // Mosaic batch hits Commons alongside other hosts; 4 parallel was too easy to saturate the queue.
  'commons.wikimedia.org': 8,
  'upload.wikimedia.org': 6,
  'api.europeana.eu': 4,
  'archive.org': 2,
  'openlibrary.org': 2,
  'api.vam.ac.uk': 4,
  'openaccess-api.clevelandart.org': 6,
  'api.wellcomecollection.org': 6,
  'api.artic.edu': 2,
  'digital.bodleian.ox.ac.uk': 3,
  'iiif.bodleian.ox.ac.uk': 4,
  'data.getty.edu': 2,
  'collections.library.yale.edu': 2,
  'data.artmuseum.princeton.edu': 3,
  'data.fitzmuseum.cam.ac.uk': 2,
  'www.brooklynmuseum.org': 2,
  'data.ng.ac.uk': 3,
  'media.ng-london.org.uk': 4,
  'raw.githubusercontent.com': 1,
  'lab.ndl.go.jp': 3,
  'dl.ndl.go.jp': 4,
  'jpsearch.go.jp': 2,
  'gallica.bnf.fr': 3,
  'data.tepapa.govt.nz': 4,
};
function hostRateLimit(host, fn) {
  var lim = HOST_MAX_PARALLEL[host];
  if (!lim || lim <= 0) return fn();
  if (!_hostQueues[host]) _hostQueues[host] = [];
  if (_hostActive[host] == null) _hostActive[host] = 0;
  return new Promise(function(resolve, reject) {
    _hostQueues[host].push({ fn: fn, resolve: resolve, reject: reject });
    _hostPump(host);
  });
}
function _hostPump(host) {
  var lim = HOST_MAX_PARALLEL[host] || 0;
  if (!lim) return;
  var q = _hostQueues[host];
  if (!q || !q.length) return;
  while ((_hostActive[host] || 0) < lim && q.length) {
    _hostActive[host] = (_hostActive[host] || 0) + 1;
    var job = q.shift();
    job.fn().then(job.resolve, job.reject).finally(function() {
      _hostActive[host] = Math.max(0, (_hostActive[host] || 1) - 1);
      _hostPump(host);
    });
  }
}

function fetchWithTimeout(url, ms, headers, body, mosaicExtraSignal) {
  var t0 = Date.now();
  var host = '';
  try {
    host = new URL(String(url)).hostname;
  } catch (e) {}
  var mergedUser = null;
  if (_searchAbortSignal || mosaicExtraSignal) {
    var parts = [];
    if (_searchAbortSignal) parts.push(_searchAbortSignal);
    if (mosaicExtraSignal) parts.push(mosaicExtraSignal);
    mergedUser = parts.length === 1 ? parts[0] : (typeof AbortSignal.any === 'function' ? AbortSignal.any(parts) : parts[0]);
  }
  var init = { signal: _combinedFetchSignal(ms, mergedUser) };
  if (headers && typeof headers === 'object') init.headers = headers;
  if (body != null && String(body).length) {
    init.method = 'POST';
    init.body = body;
  }
  var doFetch = function() { return fetch(url, init); };
  if (_searchAbortSignal && _searchAbortSignal.aborted) {
    return Promise.reject(Object.assign(new Error('Search aborted'), { name: 'AbortError' }));
  }
  if (mosaicExtraSignal && mosaicExtraSignal.aborted) {
    return Promise.reject(Object.assign(new Error('Search aborted'), { name: 'AbortError' }));
  }
  return hostRateLimit(host, doFetch)
    .then(function(r) {
      if (_apiDebugSink) {
        try {
          _apiDebugSink({ host: host, status: r.status, ok: r.ok, ms: Date.now() - t0 });
        } catch (e) {}
      }
      return r;
    })
    .catch(function(err) {
      if (_apiDebugSink) {
        try {
          _apiDebugSink({ host: host, error: err && err.name ? err.name : String(err), ms: Date.now() - t0 });
        } catch (e) {}
      }
      return Promise.reject(err);
    });
}
// Inner per-request caps (5–7s) were aborting while outer timedQuery still had budget — looked like empty APIs.
var HTTP_MS = 14000;
var HTTP_MS_MET_OBJECT = 12000;
/** Te Papa: parallel dual-query uses max(2) latency, not sum — keep each hop tight. */
var TE_PAPA_HTTP_MS = 4000;
/** Tate collection CSV (~24MB) — needs a longer read than typical JSON APIs. */
var TATE_CSV_MS = 120000;

/** Set from search.js during bulk + desperate phases — relaxes strict year/date gates on aggregators. */
var _bulkDesperateRelax = false;
function setBulkDesperateRelax(v) {
  _bulkDesperateRelax = !!v;
}

// Wikimedia-only fetch — serialised through the rate limiter above
var WIKI_UA = { 'User-Agent': 'Iconothica/1.0 (iconothica.com; public domain art research)' };
function wikiApiFetch(url, ms, extraSignal) {
  return wikiRateLimit(function() { return fetchWithTimeout(url, ms, WIKI_UA, undefined, extraSignal); });
}

/**
 * Wikimedia APIs occasionally return non-JSON HTML (e.g. throttling/interstitial pages) with a 200.
 * Parse defensively and surface a synthetic 429 to the apiDebugSink so the search layer can back off.
 */
async function wikiApiFetchJson(url, ms, extraSignal) {
  var r = await wikiApiFetch(url, ms, extraSignal);
  var host = '';
  try { host = (new URL(url)).host; } catch (e) {}
  function retryAfterMsFromResponse(resp) {
    if (!resp || !resp.headers) return 0;
    var raw = typeof resp.headers.get === 'function' ? resp.headers.get('retry-after') : resp.headers['retry-after'];
    if (raw == null || raw === '') return 0;
    var sec = parseInt(String(raw).trim(), 10);
    if (!isNaN(sec) && sec > 0 && sec < 7200) return sec * 1000;
    return 0;
  }
  var text = '';
  try {
    text = await r.text();
  } catch (e) {
    return null;
  }
  if (r.status === 429) {
    var raMs = retryAfterMsFromResponse(r);
    wikiMarkThrottle(raMs > 0 ? raMs : 8000);
    if (_apiDebugSink && host) {
      try {
        _apiDebugSink({ host: host, status: 429, ok: false, synthetic: true, ms: 0 });
      } catch (e2) {}
    }
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    // Common body: "You are making too many requests" (HTML/plain), 429 throttle page.
    var throttled =
      /too many requests|please reduce your request rate|rate limit/i.test(text || '');
    if (throttled) {
      wikiMarkThrottle(5500);
    }
    console.warn('[wiki] non-JSON from ' + host + ':', (text || '').slice(0, 120));
    if (_apiDebugSink && host) {
      try {
        _apiDebugSink({ host: host, status: throttled ? 429 : 0, ok: false, synthetic: throttled, ms: 0 });
      } catch (e2) {}
    }
    return null;
  }
}

// Image URLs that need proxying for the browser to load them
// (Wikimedia TIFF thumbnails, etc.).  The server returns /proxy?url=...
// and the browser loads through our proxy route.
//
// Art Institute of Chicago IIIF is **not** proxied: Cloudflare blocks
// non-browser server requests (403), and the browser can load artic.edu
// IIIF URLs directly (no CORS issue for <img>).
function proxyImageUrl(url) {
  return '/proxy?url=' + encodeURIComponent(url);
}

/**
 * Wikimedia Commons — use direct https URLs in the grid (browser loads upload.wikimedia.org / Special:FilePath).
 * Same-origin /proxy added latency and could fail while Commons CDN allows normal hotlinking for media files.
 */
function wikimediaImageProxyUrl(url) {
  if (!url || typeof url !== 'string') return url;
  // Default: return direct URLs. Proxying every Commons thumb can trigger WMF 429 throttling,
  // which is worse than the occasional client-side hotlink block. The UI retries via /proxy on img.onerror.
  return url;
}

/** National Gallery London IIIF — direct CDN URLs often 403 / placeholder in-browser (Cloudflare); same-origin proxy fixes grid + download. */
function nationalGalleryLondonImageUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (url.toLowerCase().indexOf('media.ng-london.org.uk') !== -1) return proxyImageUrl(url);
  return url;
}

// Europeana Thumbnail API v2 — max width is w400 (w200 default if omitted). Legacy api/v2/thumbnail-by-url
// omitted size and served ~200px previews; BSB/German Collections looked tiny in the grid.
function europeanaThumb(url) {
  if (!url) return '';
  return 'https://api.europeana.eu/thumbnail/v2/url.json?uri=' + encodeURIComponent(url) + '&type=IMAGE&size=w400';
}

/**
 * Same-origin /proxy for api.europeana.eu — avoids Firefox/uBlock blocking third-party thumbnail
 * requests; server resolves JSON/302 to image bytes (see server.js handleProxy).
 */
function europeanaSameOriginThumb(u) {
  if (!u) return '';
  return /api\.europeana\.eu/i.test(u) ? proxyImageUrl(u) : u;
}

/**
 * Prefer direct HTTPS image URLs in the UI — direct IIIF/JPEG links load reliably in <img>.
 * Europeana thumbnail API URLs are proxied so <img> receives image/* bytes.
 */
function europeanaDisplayThumb(edmUrl) {
  if (!edmUrl) return '';
  var u = String(edmUrl).trim();
  var lower = u.toLowerCase();
  if (!/^https:\/\//i.test(u)) return europeanaSameOriginThumb(europeanaThumb(u));
  // German digitization hosts often block or CORP-reject cross-origin <img>; same-origin /proxy matches Europeana thumbs.
  var germanHotlink = /fotothek\.|slub-dresden\.|digitale-sammlungen\.|deutsche-digitale|bsb-muenchen\.|sammlungen\.|lbimages\.|museen-in-bayern/i.test(lower);
  if (germanHotlink) return proxyImageUrl(u);
  if (/(?:\.(jpg|jpeg|png|gif|webp|tif|tiff))(?:\?|$)/i.test(lower) || /\/image\/|iiif|\/iiif\//i.test(lower))
    return u;
  return europeanaSameOriginThumb(europeanaThumb(u));
}

/** Extract first preview URL from Europeana Search API (rich profile shape varies). */
function edPreviewFirst(item) {
  if (!item || !item.edmPreview) return '';
  var ep = item.edmPreview;
  if (Array.isArray(ep)) ep = ep[0];
  if (ep && typeof ep === 'object' && ep.url) return String(ep.url).trim();
  if (typeof ep === 'string') return ep.trim();
  return '';
}

/** Prefer API-provided preview URL (direct image); else build thumb from edmIsShownBy. */
function europeanaRowThumb(item) {
  var raw = edPreviewFirst(item);
  if (raw && /^https?:\/\//i.test(raw)) return europeanaSameOriginThumb(raw);
  if (!item || !item.edmIsShownBy || !item.edmIsShownBy[0]) return '';
  return europeanaDisplayThumb(item.edmIsShownBy[0]);
}

/**
 * Lightbox / “full” display URL — must load in <img> in the browser.
 * When edmIsShownBy is already a direct JPEG/IIIF or German host URL, use that (via europeanaDisplayThumb +
 * /proxy) so the lightbox is not capped at 400px Europeana thumbs. Otherwise fall back to w400 thumb API.
 */
function europeanaRowDownloadUrl(item) {
  if (!item || !item.edmIsShownBy || !item.edmIsShownBy[0]) return europeanaRowThumb(item);
  var raw = item.edmIsShownBy[0];
  var disp = europeanaDisplayThumb(raw);
  if (disp) {
    var low = disp.toLowerCase();
    if (low.indexOf('thumbnail/v2/url.json') === -1 && low.indexOf('thumbnail-by-url.json') === -1 && low.indexOf('/thumbnail/v') === -1) {
      return disp;
    }
  }
  return europeanaSameOriginThumb(europeanaThumb(raw)) || europeanaRowThumb(item);
}

// Some Europeana edmIsShownBy URLs are non-image download endpoints that require
// sessions/authentication, or ASP.NET pages that return 405/errors.
// Filter these out before building results.
var BAD_EU_URL_RE = /stiahnut|\/download\b|getfile|\.aspx\?|imageproxy\/proxy\.aspx|\/attachment\/|\/export\?|content-disposition|\/getbild\?/i;
function isUsableEuropeanaImageUrl(url) {
  if (!url) return false;
  if (BAD_EU_URL_RE.test(url)) return false;
  // Must look like a direct image path (has image extension, or known CDN patterns)
  // Accept anything ending in common image extensions or from known image CDNs
  var lower = url.toLowerCase();
  var hasExt = /\.(jpg|jpeg|png|gif|tif|tiff|webp)(\?|$)/.test(lower);
  var knownCdn = lower.indexOf('iiif') !== -1 || lower.indexOf('images.') !== -1
              || lower.indexOf('/image/') !== -1 || lower.indexOf('cdn.') !== -1
              || lower.indexOf('media.') !== -1
              // Google Arts & Culture CDN — used by Rijksmuseum, many European museums via Europeana.
              // Returns image/jpeg with CORS open; no extension in URL but perfectly loadable.
              || lower.indexOf('lh3.googleusercontent.com') !== -1
              || lower.indexOf('lh4.googleusercontent.com') !== -1
              || lower.indexOf('lh5.googleusercontent.com') !== -1
              || lower.indexOf('lh6.googleusercontent.com') !== -1;
  // Also allow well-known museum domains regardless of extension
  var knownDomain = /fotothek\.|slub-dresden\.|palazzomadama\.|gallica\.|bnf\.fr|kb\.nl|rijksmuseum\.|wellcome\.|digitalt\.museum|kulturarv\.|lbimages\.|digi\.vatlib|wellcomecollection|deutsche-digitale|digitale-sammlungen|sammlungen\.|bsb-muenchen|museen-in-bayern|natmus\.dk|smk\.dk/i.test(lower);
  return hasExt || knownCdn || knownDomain;
}

function cleanUrl(url) {
  if (!url) return '';
  var s = String(url).trim();
  var lower = s.toLowerCase();
  var marker = '/proxy?url=';
  var at = lower.indexOf(marker);
  if (at >= 0) {
    var enc = s.slice(at + marker.length);
    var amp = enc.indexOf('&');
    if (amp >= 0) enc = enc.slice(0, amp);
    try { return decodeURIComponent(enc); } catch (e) {}
  }
  return s;
}

/** Normalised URL key for cross-search dedup (matches bucket-pool multi-archive path). */
function imageUrlFingerprint(raw) {
  if (!raw) return '';
  var u = cleanUrl(String(raw).trim()).toLowerCase();
  // Europeana thumbnail service: identity is entirely in the ?uri=… query param —
  // stripping it would make ALL Europeana thumbnails share one fingerprint.
  // Also covers the older thumbnail-by-url.json endpoint for the same reason.
  if (u.indexOf('thumbnail-by-url.json') !== -1 ||
      (u.indexOf('europeana.eu/thumbnail') !== -1 && u.indexOf('?') !== -1)) {
    if (u.length <= 600) return u;
    return u.slice(0, 120) + '::' + u.length + '::' + u.slice(-80);
  }
  var q = u.indexOf('?');
  if (q >= 0) u = u.slice(0, q);
  if (u.length <= 100) return u;
  // Long CDN paths often share a 100+ char prefix; keep head for stability plus tail so distinct assets
  // do not collapse (pool-assembler "long URLs sharing first 100 chars" regression).
  return u.slice(0, 100) + '::' + u.length + '::' + u.slice(-48);
}

// ── API FETCHERS ─────────────────────────────────────────

// Met returns 403 for many datacenter / non-browser clients; avoid burning ~300ms per query for the rest of the run.
var _metCollectionApiForbidden = false;

async function fetchMet(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    if (_metCollectionApiForbidden) return [];
    var s=await fetchWithTimeout('https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&isPublicDomain=true&q='+encodeURIComponent(term), HTTP_MS).then(function(r){
      if (r.status === 403) {
        _metCollectionApiForbidden = true;
        console.warn('Met collection API returned 403 — skipping further Met queries this process');
      }
      if (!r.ok) return {objectIDs:null};
      return r.json();
    });
    if (!s.objectIDs||!s.objectIDs.length) return [];
    // Never discard hits just because total matches is huge — the API still returns a finite
    // objectID list; skipping here caused "0 results" for common terms (e.g. "japanese", "buddhist").
    // Randomise the starting slice so repeat searches yield different items
    var allIds=s.objectIDs.slice(); shuffle(allIds);
    // Was hard-capped at 14 object fetches — with large `n` from bulk search that meant thousands of
    // distinct queries still only ever *materialised* ~14 Met images each, then global per-search URL
    // dedup collapsed the pool. Scale up with requested row cap (bounded for latency).
    // Upper bound was 56; 28 halves Met HTTP load while still giving enough objects for large n.
    // History: was hard-capped at 14 which caused zero-results for common terms — don't go below 16.
    var maxFetch = Math.min(Math.max(16, Math.min(n * 2, 28)), allIds.length);
    var idStart = Math.floor(Math.random() * Math.max(1, allIds.length - maxFetch + 1));
    var ids = allIds.slice(idStart, idStart + maxFetch);
    var promises=ids.map(function(id){
      return fetchWithTimeout('https://collectionapi.metmuseum.org/public/collection/v1/objects/'+id, HTTP_MS_MET_OBJECT)
        .then(function(r){ return r.ok?r.json():null; }).catch(function(){return null;});
    });
    var objects=await Promise.all(promises);
    var results=[];
    objects.forEach(function(o){
      if (!o||!o.primaryImage||results.length>=n) return;
      if (mosaicBatch && mosaicBatchMapTitle(o.title||'')) return;
      results.push({title:o.title||'Untitled',artist:o.artistDisplayName||'Unknown',date:o.objectDate||'',source:'Metropolitan Museum',medium:o.medium||'',description:[o.medium,o.classification].filter(Boolean).join(' · '),downloadUrl:o.primaryImage,thumbnailUrl:o.primaryImage,sourceUrl:o.objectURL||''});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchChicago(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var base = 'https://api.artic.edu/api/v1/artworks/search?q='+encodeURIComponent(term)+'&limit='+(n*4)+'&fields=id,title,artist_display,date_display,medium_display,image_id,is_public_domain';
    var bump = opts.mosaicPageBump != null ? Math.abs(opts.mosaicPageBump | 0) : 0;
    var maxPage = 6;
    var page = mosaicBatch ? 1 + (bump % maxPage) : Math.floor(Math.random() * 6) + 1;
    var r1 = await fetchWithTimeout(base+'&page='+page, HTTP_MS, CHICAGO_HEADERS);
    if (!r1.ok) r1 = await fetchWithTimeout(base+'&page=1', HTTP_MS, CHICAGO_HEADERS);
    var d = r1.ok ? await r1.json() : null;
    if (!d || !d.data || !d.data.length) {
      var r2 = await fetchWithTimeout(base+'&page=1', HTTP_MS, CHICAGO_HEADERS);
      d = r2.ok ? await r2.json() : null;
    }
    if (!d || !d.data) return [];
    if (mosaicBatch && d.pagination && d.pagination.total_pages) {
      maxPage = Math.max(1, Math.min(40, Number(d.pagination.total_pages) || 6));
      if (!d.data.length && maxPage > 1) {
        page = 1 + (bump % maxPage);
        r1 = await fetchWithTimeout(base + '&page=' + page, HTTP_MS, CHICAGO_HEADERS);
        if (!r1.ok) r1 = await fetchWithTimeout(base + '&page=1', HTTP_MS, CHICAGO_HEADERS);
        d = r1.ok ? await r1.json() : null;
      }
    }
    if (!d || !d.data) return [];
    var items=d.data.filter(function(o){return o.image_id && o.is_public_domain;}); shuffle(items);
    var chicResults = [];
    items.slice(0,n*2).forEach(function(o){
      if (chicResults.length >= n) return;
      if (mosaicBatch && mosaicBatchMapTitle(o.title||'')) return;
      var iiifBase = 'https://www.artic.edu/iiif/2/' + o.image_id;
      // Use !843,843 (fit-within) so small-format prints (hashira-e etc.) don't trigger
      // Cantaloupe's "scale in excess of 100%" rejection. full/full gives native resolution.
      // Direct HTTPS URLs — do not proxyImageUrl (Cloudflare blocks server-side IIIF fetch).
      chicResults.push({title:o.title||'Untitled',artist:o.artist_display||'Unknown',date:o.date_display||'',source:'Art Institute of Chicago',description:o.medium_display||'',downloadUrl:iiifBase+'/full/full/0/default.jpg',thumbnailUrl:iiifBase+'/full/!843,843/0/default.jpg',sourceUrl:'https://www.artic.edu/artworks/'+o.id});
    });
    return chicResults;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchCleveland(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var skip = mosaicBatch && opts.mosaicPageBump != null
      ? (Math.abs(opts.mosaicPageBump | 0) % 32) * n
      : Math.floor(Math.random() * 8) * n;
    var d=await fetchWithTimeout('https://openaccess-api.clevelandart.org/api/artworks/?q='+encodeURIComponent(term)+'&has_image=1&cc0=1&limit='+(n*4)+'&skip='+skip, HTTP_MS).then(function(r){return r.json();});
    if (!d.data||!d.data.length) // retry from beginning if random offset empty
      d=await fetchWithTimeout('https://openaccess-api.clevelandart.org/api/artworks/?q='+encodeURIComponent(term)+'&has_image=1&cc0=1&limit='+(n*4), HTTP_MS).then(function(r){return r.json();});
    if (!d.data) return [];
    var items=d.data.slice(); shuffle(items);
    var results=[];
    items.forEach(function(o){
      if (results.length>=n) return;
      var full=(o.images&&o.images.print&&o.images.print.url)||(o.images&&o.images.full&&o.images.full.url)||(o.images&&o.images.web&&o.images.web.url)||null;
      if (!full) return;
      if (mosaicBatch && mosaicBatchMapTitle(o.title||'')) return;
      results.push({title:o.title||'Untitled',artist:(o.creators&&o.creators[0]&&o.creators[0].description)||'Unknown',date:o.creation_date||'',medium:o.technique||'',source:'Cleveland Museum of Art',description:[o.technique,o.type].filter(Boolean).join(' · '),downloadUrl:full,thumbnailUrl:(o.images&&o.images.web&&o.images.web.url)||full,sourceUrl:'https://www.clevelandart.org/art/'+o.accession_number});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchHarvard(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Harvard Art Museums API key expired; original Europeana DATA_PROVIDER filter
  // returns 0 items (Harvard not indexed in Europeana). Using Europeana Germany
  // (Deutsche Fotothek / Bayerische Staatsbibliothek) at page 2 to complement fetchBSB.
  try {
    var eqH = normalizeEuropeanaQuery(term);
    if (!eqH) return [];
    // Germany has 100k+ records; wide random offset avoids BSB overlap and gives fresh picks.
    var start = Math.floor(Math.random() * 150) * n + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqH)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+start;
    var hr = await fetchEuropeanaSearchJson(url);
    var d = { items: hr.items };
    if (!d.items || !d.items.length) {
      // Previously three sequential Europeana calls (up to ~3×HTTP_MS) — second searches felt stuck at "pool 0".
      var eqHs = shortenEuropeanaQuery(eqH, 6);
      var urlShortDe =
        eqHs !== eqH
          ? 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
              + '&reusability=open&media=true&query='
              + encodeURIComponent(eqHs)
              + '&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='
              + n * 3
              + '&start='
              + start
          : null;
      var urlBroad =
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
        + encodeURIComponent(eqH)
        + '&qf=TYPE:IMAGE&rows='
        + n * 3
        + '&start='
        + start;
      var parallel = [fetchEuropeanaSearchJson(urlBroad)];
      if (urlShortDe) parallel.unshift(fetchEuropeanaSearchJson(urlShortDe));
      var batches = await Promise.all(parallel);
      var merged = [];
      for (var bi = 0; bi < batches.length; bi++) {
        if (batches[bi].items && batches[bi].items.length) merged = merged.concat(batches[bi].items);
      }
      d = { items: merged };
    }
    if (!d.items || !d.items.length) return [];
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var hvTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(hvTit)) return;
      results.push({
        title: hvTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'German Collections (BSB)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchHarvard error:",e.message||e);return [];}
}

async function fetchWellcome(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    // Catalogue API rejects pageSize > 100 with HTTP 400 ("integer < 100" in schema).
    var pageSize = Math.min(100, Math.max(12, n * 4));
    var urlBroad = function(page) {
      return 'https://api.wellcomecollection.org/catalogue/v2/works?query='+encodeURIComponent(term)
        +'&availabilities=online&pageSize='+pageSize+'&page='+page;
    };
    var urlBooks = function(page) {
      return 'https://api.wellcomecollection.org/catalogue/v2/works?query='+encodeURIComponent(term)
        +'&workType=k&availabilities=online&pageSize='+pageSize+'&page='+page;
    };
    var bump = opts.mosaicPageBump != null ? Math.abs(opts.mosaicPageBump | 0) : 0;
    var maxPage = mosaicBatch ? 24 : 6;
    var wPage = mosaicBatch ? 1 + (bump % maxPage) : Math.floor(Math.random() * maxPage) + 1;
    var r;
    var d = null;
    if (mosaicBatch) {
      r = await fetchWithTimeout(urlBroad(wPage), HTTP_MS, JSON_ACCEPT);
      d = r.ok ? await r.json() : null;
      if (d && d.totalResults) {
        var tp = Math.ceil(Number(d.totalResults) / pageSize);
        maxPage = Math.max(1, Math.min(40, tp));
        if ((!d.results || !d.results.length) && maxPage > 1) {
          wPage = 1 + (bump % maxPage);
          r = await fetchWithTimeout(urlBroad(wPage), HTTP_MS, JSON_ACCEPT);
          d = r.ok ? await r.json() : null;
        }
      }
      if (!d || !d.results || !d.results.length) {
        r = await fetchWithTimeout(urlBroad(1), HTTP_MS, JSON_ACCEPT);
        d = r.ok ? await r.json() : null;
      }
    } else {
      r = await fetchWithTimeout(urlBooks(wPage), HTTP_MS, JSON_ACCEPT);
      if (!r.ok) r = await fetchWithTimeout(urlBooks(1), HTTP_MS, JSON_ACCEPT);
      d = r.ok ? await r.json() : null;
      if (!d || !d.results || !d.results.length) {
        r = await fetchWithTimeout(urlBooks(1), HTTP_MS, JSON_ACCEPT);
        d = r.ok ? await r.json() : null;
      }
      if (!d || !d.results || !d.results.length) {
        r = await fetchWithTimeout(urlBroad(1), HTTP_MS, JSON_ACCEPT);
        d = r.ok ? await r.json() : null;
      }
    }
    if (!d || !d.results) return [];
    var items=d.results.filter(function(w){return w.thumbnail&&w.thumbnail.url;});
    if (mosaicBatch) {
      items = items.filter(function(w) {
        if (mosaicBatchMapTitle(w.title||'')) return false;
        var blob = ((w.title || '') + ' ' + (String(w.description || '').slice(0, 300))).toLowerCase();
        if (/(witness seminar|arts and health|list of participants|participants'? statements|programme|typewritten|proceedings|bulletin)/i.test(blob)) {
          return false;
        }
        return !(/\b(seminar|programme|participants|statements)\b/i.test(blob) && /\b(health|witness)\b/i.test(blob));
      });
    }
    shuffle(items);
    if (!mosaicBatch) {
      // Wellcome has very rich descriptions that cause false matches - prefer title matches
      items.sort(function(a,b){
        var at = (a.title||'').toLowerCase(), bt = (b.title||'').toLowerCase();
        var tl = term.toLowerCase();
        var aMatch = tl.split(' ').filter(function(w){return w.length>4;}).some(function(w){return at.indexOf(w)!==-1;});
        var bMatch = tl.split(' ').filter(function(w){return w.length>4;}).some(function(w){return bt.indexOf(w)!==-1;});
        return (bMatch?1:0) - (aMatch?1:0);
      });
    }
    var results=[];
    items.slice(0,n).forEach(function(w){
      var thumb=w.thumbnail.url;
      // Wellcome IIIF: replace the size segment (e.g. 400, or !200,200) with "max"
      // Correct format: /image/ID/{region}/{size}/{rotation}/{quality}.{format}
      // e.g. https://iiif.wellcomecollection.org/image/V0024919/full/max/0/default.jpg
      var full = thumb.replace('iiif.wellcomecollection.org/thumbs/','iiif.wellcomecollection.org/image/').replace(/\/full\/[^/]+\//,'/full/max/');
      if (full === thumb || !full.includes('/image/')) full = thumb;
      results.push({title:w.title||'Untitled',artist:(w.contributors&&w.contributors[0]&&w.contributors[0].agent&&w.contributors[0].agent.label)||'Unknown',date:(w.production&&w.production[0]&&w.production[0].label)||'',source:'Wellcome Collection',description:(w.description||'').slice(0,200),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://wellcomecollection.org/works/'+w.id});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchRijks(term, n, themeKey, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Rijksmuseum JSON Collection API (v1) was retired (HTTP 410) in 2025.
  // We fall back to Europeana filtered to Rijksmuseum as data provider,
  // which returns the same open-access works in JSON format.
  try {
    var eqRk = normalizeEuropeanaQuery(term);
    if (!eqRk) return [];
    var q = encodeURIComponent(eqRk) + '&qf=DATA_PROVIDER:"Rijksmuseum"';
    // Rijksmuseum has 3000-5000+ results per broad term; spread across many pages for variety.
    var rijksStart = Math.floor(Math.random() * 200) * n;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+q
      +'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+(rijksStart+1);
    var rkr = await fetchEuropeanaSearchJson(url);
    if (!rkr.items||!rkr.items.length) {
      var eqRks = shortenEuropeanaQuery(eqRk, 6);
      if (eqRks !== eqRk) {
        q = encodeURIComponent(eqRks) + '&qf=DATA_PROVIDER:"Rijksmuseum"';
        url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+q
          +'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+(rijksStart+1);
        rkr = await fetchEuropeanaSearchJson(url);
      }
    }
    if (!rkr.items||!rkr.items.length) return [];
    var d = { items: rkr.items };
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      // Skip clearly modern dates
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var rijksTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(rijksTit)) return;
      results.push({
        title: rijksTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Rijksmuseum',
        description: '',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchRijks error:",e.message||e);return [];}
}

// Category overrides for Wikimedia - themes where category search is better than keyword
var WIKIMEDIA_CATEGORIES = {
  // African & Pacific (existing)
  diaspora:      ['Haitian_Vodou_art','Voodoo','Vodou_flags','Haitian_art','African_diaspora_art','Nkisi','Veve','Santería'],
  west_african:  ['Benin_Bronzes','Yoruba_art','Akan_art','Dogon_art','West_African_art','African_art'],
  central_african:['Kongo_art','Kuba_art','African_art'],
  aboriginal:    ['Aboriginal_Australian_art','Dreamtime','Indigenous_Australian_art'],
  polynesian:    ['Māori_art','Hawaiian_art','Pacific_Island_art'],
  // Jewish mysticism — avoid 'Zohar' and 'Merkabah_mysticism' which pull in
  // scholar portraits and documentary photos rather than kabbalistic art
  kabbalah:      ['Sephirot','Tree_of_life_(Kabbalah)','Kabbalistic_diagrams','Jewish_mysticism','Kabbalah','Amulets_(Judaism)'],
  // Prehistoric & rock art — huge Wikimedia corpus of public-domain photos
  prehistoric:   ['Cave_paintings','Prehistoric_art','Venus_figurines','Rock_art','Parietal_art','Paleolithic_art','Petroglyphs','Rupestrian_art'],
  // ── High-volume mainstream themes (added to maximise result counts) ──────────
  astrology:     ['Astronomical_charts','Star_atlases','Celestial_maps','Zodiac_in_art',
                  'Astrolabes','Armillary_spheres','Historical_astronomical_images',
                  'Constellation_maps','Celestial_globes'],
  alchemy:       ['Alchemy_in_art','Alchemical_symbols','Splendor_Solis',
                  'Alchemical_manuscripts','Heinrich_Khunrath','Michael_Maier'],
  manuscripts:   ['Illuminated_manuscripts','Book_of_Hours','Medieval_manuscripts',
                  'Illuminated_Haggadah','Persian_illuminated_manuscripts'],
  bestiaries:    ['Medieval_bestiaries','Physiologus'],
  anatomy:       ['Anatomical_illustrations','Andreas_Vesalius',
                  'History_of_anatomy_illustrations'],
  maps:          ['Old_maps','Portolan_charts','Historical_maps','Mappa_mundi',
                  'Antique_world_maps'],
  botanical:     ['Botanical_illustrations','Botanical_art','Maria_Sibylla_Merian'],
  zoological:    ['Natural_history_illustrations','Historia_Naturalis',
                  'Natural_history_engravings'],
  mythology:     ['Classical_mythology_in_art',"Ovid's_Metamorphoses_in_art",
                  'Greek_mythology_in_art','Roman_mythology_in_art'],
  monsters:      ['Monsters_in_art','Dragons_in_art','Mythical_creatures_in_art',
                  'Sea_monsters_in_art'],
  engraving:     ['Old_Master_prints','Albrecht_Dürer','Rembrandt_etchings',
                  'Engraving_(printmaking)'],
  emblem:        ['Emblem_books','Andrea_Alciato'],
  vanitas:       ['Vanitas','Memento_mori','Danse_macabre'],
  saints:        ['Hagiography','Angels_in_Christian_art','Archangels_in_art'],
  medieval:      ['Gothic_art','Romanesque_art','Medieval_art'],
  witchcraft:    ['Witchcraft_in_art','Francisco_Goya_prints','Los_Caprichos'],
  symbolism:     ['Symbolism_(art)','Gustave_Moreau','Odilon_Redon','Pre-Raphaelite_Brotherhood'],
  art_nouveau:   ['Art_Nouveau','Alphonse_Mucha','Aubrey_Beardsley'],
  visionary:     ['William_Blake','Francisco_Goya','Surrealism'],
  apocalypse:    ['Book_of_Revelation_in_art','Apocalypse_manuscripts','Beatus_manuscripts'],
  funerary:      ['Ancient_Egyptian_funerary_objects','Sarcophagi','Mummies'],
  // ── Esoteric / occult ─────────────────────────────────────────────────────────
  hermetic:      ['Robert_Fludd','Hermes_Trismegistus','Hermeticism','Heinrich_Cornelius_Agrippa'],
  rosicrucian:   ['Rosicrucian','Johann_Valentin_Andreae','Salon_de_la_Rose+Croix','Fama_fraternitatis'],
  gnostic:       ['Abraxas','Mithraic_art','Gnosticism','Orphism_(religion)'],
  theosophy:     ['Theosophy','Helena_Blavatsky','Annie_Besant','Éliphas_Lévi'],
  natural_magic: ['Heinrich_Cornelius_Agrippa','Giambattista_della_Porta','Paracelsus'],
  ceremonial:    ['Grimoires','John_Dee','Key_of_Solomon'],
  freemasonry:   ['Freemasonry','Masonic_symbols','Tracing_boards'],
  demonology:    ['Christian_demonology','Angels_in_art','Demons_in_art'],
  divination:    ['Tarot','Tarot_cards','Chiromancy'],
  // ── Art traditions ────────────────────────────────────────────────────────────
  slavic:        ['Slavic_mythology_in_art','Russian_folk_art','Russian_lubok','Ivan_Bilibin','Medieval_Russian_art',
                  'Folklore_of_Russia','Baba_Yaga','Viktor_Vasnetsov'],
  shinto:        ['Shinto_art','Japanese_mythology_in_art','Kami'],
  sikh:          ['Sikh_art','Guru_Nanak'],
  sufi:          ['Sufism_in_art','Rumi','Islamic_mysticism'],
  // ── Jewish mysticism ──────────────────────────────────────────────────────────
  kabbalah:      ['Sephirot','Tree_of_life_(Kabbalah)','Kabbalistic_diagrams',
                  'Jewish_mysticism','Kabbalah','Amulets_(Judaism)'],
  // ── Indigenous traditions ─────────────────────────────────────────────────────
  mandaean:      ['Mandaeism','Incantation_bowls','Aramaic_incantation_bowls'],
  yazidi:        ['Yazidis','Peacock_Angel','Bektashi_Order'],
  amazonian:     ['Tupinambá_people','Marajó_ceramic','Featherwork','Amazon_indigenous_peoples','Kayapó_people'],
  melanesian:    ['Oceanic_art','Melanesian_art','Asmat_people','Sepik_River'],
  steppe_nomad:  ['Migration_Period_art','Scythian_art','Ordos_culture','Eurasian_nomads'],
  // ── Prehistoric ───────────────────────────────────────────────────────────────
  prehistoric:   ['Cave_paintings','Prehistoric_art','Venus_figurines','Rock_art',
                  'Parietal_art','Paleolithic_art','Petroglyphs','Rupestrian_art'],
  // ── African & Pacific (existing) ──────────────────────────────────────────────
  diaspora:      ['Haitian_Vodou_art','Voodoo','Vodou_flags','Haitian_art','African_diaspora_art','Nkisi','Veve','Santería'],
  west_african:  ['Benin_Bronzes','Yoruba_art','Akan_art','Dogon_art','West_African_art','African_art'],
  central_african:['Kongo_art','Kuba_art','African_art'],
  aboriginal:    ['Aboriginal_Australian_art','Dreamtime','Indigenous_Australian_art'],
  polynesian:    ['Māori_art','Hawaiian_art','Pacific_Island_art'],
};

async function fetchWikimedia(term, n, opts) {
  opts = opts || {};
  var sourceLabel = opts.source || 'Wikimedia Commons';
  var mfaDeep = !!opts.mfaCollectionsDeep;
  /** Mosaic slideshow: not theme-constrained search — prefer volume + speed over strict art-historical filters. */
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    // Hard exclusions — modern photography and digital media
    var BAD_CATS = ['photographs taken','flickr','digital art','computer art','svg files',
      'screenshots','contemporary photographs','color photographs','black and white photographs',
      'photographs by','photos by'];
    var BAD_NAMES = ['foto_','_foto_','photo_by_','foto_by_'];

    var termBase = mfaDeep
      ? (String(term || '').trim() || 'painting')
      : String(term || '');
    // Search with bitmap filter and exclude photograph categories (MFA: Commons deepcategory — no public MFA API)
    var q;
    var fallbackSearch;
    if (mfaDeep) {
      q = termBase + ' deepcategory:"Collections of the Museum of Fine Arts, Boston" filetype:bitmap -incategory:"Photographs" -incategory:"SVG files"';
      fallbackSearch = termBase + ' deepcategory:"Collections of the Museum of Fine Arts, Boston" filetype:bitmap';
    } else if (mosaicBatch) {
      // Negative categories blunt the “random term → ranked wall of map scans” effect on Commons.
      var _mosaicNeg = ' -incategory:"Maps" -incategory:"Old maps" -incategory:"Cartography" -incategory:"Maps of the world" -incategory:"Map images"';
      q = (String(termBase || '').trim() || 'painting') + ' filetype:bitmap' + _mosaicNeg;
      fallbackSearch = (String(termBase || '').trim() || 'art') + ' filetype:bitmap' + _mosaicNeg;
    } else {
      q = termBase + ' -incategory:"Photographs" -incategory:"SVG files" filetype:bitmap';
      fallbackSearch = termBase + ' filetype:bitmap';
    }
    // Random offset so repeat terms / section-wide searches don't all pull the same first page of hits
    // (per-search URL dedup then discarded everything else as "duplicate").
    // sroffset can land past totalhits → empty `search` even when Commons has many matches.
    // Mosaic: never “snap back” to offset 0 when we know totalhits — pick a new random in-range offset.
    var srLim = Math.min(50, Math.max(20, n * 4));
    var maxRandSlot = mosaicBatch ? 2000 : (_bulkDesperateRelax ? 90 : 72);
    /** Mosaic batch passes mosaicSrOffsetBump so repeat queries don’t all land on the same sr window. */
    var srBump = opts.mosaicSrOffsetBump != null ? (Math.abs(opts.mosaicSrOffsetBump | 0) % 8001) : 0;
    var srOff = randomInt0Through(maxRandSlot) * 40 + srBump;
    var wikiWaveSig = opts.mosaicWaveSignal || null;

    function wikiListSearch(srsearch, offset) {
      return wikiApiFetchJson(
        'https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(srsearch) +
          '&srnamespace=6&srlimit=' + srLim + '&sroffset=' + offset + '&format=json&origin=*',
        HTTP_MS,
        wikiWaveSig
      );
    }

    function wikiMosaicRandomOffsetFromTotalHits(totalHits) {
      var thn = totalHits | 0;
      if (thn <= 0) return 0;
      var maxOff = Math.max(0, thn - srLim);
      return maxOff === 0 ? 0 : randomInt0Through(maxOff);
    }

    var d = await wikiListSearch(q, srOff);
    if (!d) return [];
    var th = (d.query && d.query.searchinfo && typeof d.query.searchinfo.totalhits === 'number')
      ? d.query.searchinfo.totalhits
      : null;
    if (th != null && th > 0 && srOff >= th) {
      var fixOff = mosaicBatch ? wikiMosaicRandomOffsetFromTotalHits(th) : 0;
      d = await wikiListSearch(q, fixOff);
      if (!d) return [];
      th = (d.query && d.query.searchinfo && typeof d.query.searchinfo.totalhits === 'number')
        ? d.query.searchinfo.totalhits
        : th;
    }
    if (!d.query || !d.query.search || !d.query.search.length) {
      if (mosaicBatch && th != null && th > 0) {
        var retryOff = wikiMosaicRandomOffsetFromTotalHits(th);
        d = await wikiListSearch(q, retryOff);
        if (!d) return [];
        th = (d.query && d.query.searchinfo && typeof d.query.searchinfo.totalhits === 'number')
          ? d.query.searchinfo.totalhits
          : th;
      } else if (srOff > 0) {
        d = await wikiListSearch(q, 0);
        if (!d) return [];
        th = (d.query && d.query.searchinfo && typeof d.query.searchinfo.totalhits === 'number')
          ? d.query.searchinfo.totalhits
          : th;
      }
    }
    if (!d.query || !d.query.search || !d.query.search.length) {
      // Fallback query shape — mosaic: random offset (totalhits for `q` does not apply to `fallbackSearch`).
      var fbOff = mosaicBatch ? (randomInt0Through(maxRandSlot) * 40 + (srBump % 4000)) : 0;
      d = await wikiListSearch(fallbackSearch, fbOff);
      if (!d) return [];
      if ((!d.query || !d.query.search || !d.query.search.length) && mosaicBatch) {
        var thFb = (d.query && d.query.searchinfo && typeof d.query.searchinfo.totalhits === 'number')
          ? d.query.searchinfo.totalhits
          : null;
        if (thFb != null && thFb > 0) {
          d = await wikiListSearch(fallbackSearch, wikiMosaicRandomOffsetFromTotalHits(thFb));
        } else {
          d = await wikiListSearch(fallbackSearch, 0);
        }
      }
    }
    if (!d) return [];
    if (!d.query || !d.query.search || !d.query.search.length) {
      // Category-filtered Mosaic queries can legitimately return 0 hits; one plain bitmap search before giving up.
      if (mosaicBatch) {
        // Must keep the same map/category negatives as the primary mosaic query — plain `filetype:bitmap`
        // alone reverts to Commons’ ranked “maps & plans” wall (users see endless cartography in early tiles).
        var qPlain = (String(termBase || '').trim() || 'painting') + ' filetype:bitmap' + _mosaicNeg;
        var plainOff = randomInt0Through(maxRandSlot) * 40 + srBump;
        d = await wikiListSearch(qPlain, plainOff);
        if (!d || !d.query || !d.query.search || !d.query.search.length) {
          d = await wikiListSearch(qPlain, 0);
        }
      }
      if (!d || !d.query || !d.query.search || !d.query.search.length) return [];
    }

    // One imageinfo round-trip per search when possible: multi-batch walks (14 titles × many chunks) each
    // hit the global wiki queue serially → section-wide runs exceeded ~90s (debug 21). Use a random
    // contiguous window up to 50 titles (API limit) for diversity; second window only in desperate/bulk relax.
    var poolTitles = d.query.search.map(function(r) { return r.title; });
    var wikiDateCutoff = _bulkDesperateRelax ? 2005 : 1995;
    /** Primary pass: keep sharp grid assets. Fallback (only if strict pass yields 0 rows): allow smaller historical scans. */
    var wikiMinWidthStrict = _bulkDesperateRelax ? 680 : 800;
    var wikiMinWidthRelaxed = 640;
    function rowFromWikiPage(page, relaxWidth) {
      if (!page.imageinfo || !page.imageinfo[0]) return null;
      var ii = page.imageinfo[0];
      if (!ii.url) return null;
      var mime = (ii.mime||'').toLowerCase();
      if (mime.indexOf('svg') !== -1) return null;
      if (mime.indexOf('pdf') !== -1 || mime.indexOf('djvu') !== -1) return null;
      var isTiff = mime.indexOf('tiff') !== -1 || mime.indexOf('tif') !== -1;
      if (isTiff && (!ii.thumburl || ii.thumburl === ii.url)) return null;
      var minW = mosaicBatch ? 400 : (relaxWidth ? wikiMinWidthRelaxed : wikiMinWidthStrict);
      if (!ii.width || ii.width < minW) return null;

      var meta = ii.extmetadata || {};
      var dateStr = (meta.DateTimeOriginal&&meta.DateTimeOriginal.value)||'';
      if (!mosaicBatch) {
        var yr = dateStr.match(/(19[6-9][0-9]|20[0-9][0-9])/);
        if (yr) {
          var y = parseInt(yr[1], 10);
          if (y > wikiDateCutoff) {
            var tlow = (page.title || '').toLowerCase();
            var histCue = /(zodiac|celest|astrol|horoscope|chart|atlas|map|diagram|engrav|woodcut|manuscript|folio|plate|firmament|uranometria|calendar|sphere|eclipse|constellation|ptolemy|kepler|cellarius|fludd|tetrabiblos|almagest|moon|sun|star|planet|medieval|1[0-9]{3}|16th|17th|18th|19th)/i.test(tlow);
            if (!histCue) return null;
          }
        }
      }

      var cats = (page.categories||[]).map(function(cat){ return cat.title.toLowerCase(); });
      /**
       * Mosaic: Commons search still returns huge ranked windows of folio / ledger scans for "random"
       * art-history terms. Downrank (not ban) text-forward manuscript hits so the grid can show
       * paintings, prints, objects, maps — not six leaves from the same hand.
       */
      if (mosaicBatch) {
        var catBlob = cats.length ? cats.join(' ') : '';
        var ptitle = (page.title || '').toLowerCase();
        var msCue = /(illuminated manuscript|manuscript folio|manuscript page|parchment|vellum|palimpsest|codex|missal|breviary|psalter|haggadah|notarial|ledger|account book|folio [0-9]{1,4}|f\. ?[0-9]{1,4}r|f\. ?[0-9]{1,4}v|leaf [0-9]{1,4}|verso|recto|antiphonary|gradual \(manuscript|book of hours)/i;
        if (msCue.test(catBlob + ' ' + ptitle) && randomInt0Through(9) < 8) {
          return null;
        }
        var mapCue = /(category:maps|category:old maps|category:cartography|historical maps|cartograph|portolan|mappa mundi|nautical chart|atlas of|globe gore|topographic maps|survey maps|\bmap\b|\bmaps\b|\bcarte\b|\bkarte\b|\bkaart\b|\bkaert\b|\bcharte\b|\bpianta\b|planisphere|geograph|chart\s+of\b|star\s+chart|sky\s+map|mappemonde|orbis\s+terrarum|plan\s+de\b|plan\s+du\b|plano\s+de\b|grundri[sß]+)/i;
        if (mapCue.test(catBlob + ' ' + ptitle)) {
          return null;
        }
      }
      if (!mosaicBatch && cats.some(function(cat){
        return BAD_CATS.some(function(b){ return cat.indexOf(b) !== -1; });
      })) return null;

      var fname = (page.title||'').toLowerCase();
      if (BAD_NAMES.some(function(b){ return fname.indexOf(b) !== -1; })) return null;

      var lic = ((meta.LicenseShortName&&meta.LicenseShortName.value)||'').toLowerCase();
      var restricted = lic && lic.indexOf('pd') === -1 && lic.indexOf('cc') === -1 &&
                       lic.indexOf('public') === -1 && lic.indexOf('free') === -1 &&
                       lic !== '';
      if (restricted) return null;

      var rawThumb = ii.thumburl || '';
      var isThumbSameAsFull = rawThumb && rawThumb === ii.url;
      var fname_raw = (page.title||'').replace('File:','').replace(/ /g,'_');
      var fname_enc = encodeURIComponent(fname_raw);
      // Grid thumbs: keep small so Wikimedia renders as fast as other sources.
      var fallbackThumb = 'https://commons.wikimedia.org/wiki/Special:FilePath/'+fname_enc+'?width=360';
      var thumbUrl = (rawThumb && !isThumbSameAsFull) ? rawThumb : fallbackThumb;
      if (thumbUrl && /upload\.wikimedia\.org\/wikipedia\/commons\/thumb\//i.test(thumbUrl)) {
        // Normalize thumb width down; Commons often returns larger thumbs than requested.
        thumbUrl = thumbUrl.replace(/\/(\d{2,4})px-/, '/360px-');
      }
      // For TIFFs we can't link to the original (browser can't render TIFF), but Wikimedia generates
      // JPEG thumbnails at any width — bump the download URL to 2400px for a high-res lightbox image.
      var dlUrl = (isTiff && rawThumb && !isThumbSameAsFull)
        ? rawThumb.replace(/\/(\d+)px-/, '/2400px-')
        : ii.url;

      var titleOut = (page.title || '').replace('File:', '').replace(/\.\w+$/,'').replace(/_/g, ' ');
      var descOut = cleanWikiMeta((meta.ImageDescription && meta.ImageDescription.value) || '').slice(0, 200);
      if (mosaicBatch) {
        var wikiThemeKey = opts.mosaicThemeKey || '';
        var wikiCheck = {
          title: titleOut,
          description: descOut + ' ' + (cats.length ? cats.join(' ') : ''),
        };
        if (mosaicContentFilter.mosaicRowLikelyMap(wikiCheck, wikiThemeKey)) return null;
      }

      return {
        title: titleOut,
        artist: cleanWikiMeta((meta.Artist&&meta.Artist.value)||'Unknown').slice(0,100),
        date: dateStr.slice(0,50),
        source: sourceLabel,
        description: descOut,
        downloadUrl: wikimediaImageProxyUrl(dlUrl),
        thumbnailUrl: wikimediaImageProxyUrl(thumbUrl),
        sourceUrl: 'https://commons.wikimedia.org/wiki/'+encodeURIComponent(page.title||'')
      };
    }

    function collectFromTitles(titleSlice) {
      if (!titleSlice || !titleSlice.length) return Promise.resolve([]);
      return wikiApiFetchJson('https://commons.wikimedia.org/w/api.php?action=query&titles='+encodeURIComponent(titleSlice.join('|'))+'&prop=imageinfo|categories&iiprop=url|size|mime|extmetadata&iiurlwidth=360&clshow=!hidden&cllimit=20&format=json&origin=*', HTTP_MS, wikiWaveSig).then(function(info) {
        var out = [];
        if (!info || !info.query || !info.query.pages) return out;
        var pages = Object.values(info.query.pages);
        shuffle(pages);
        for (var pi = 0; pi < pages.length && out.length < n; pi++) {
          var row = rowFromWikiPage(pages[pi], mosaicBatch);
          if (row) out.push(row);
        }
        return out;
      });
    }

    function collectFromTitlesRelaxed(titleSlice) {
      if (!titleSlice || !titleSlice.length) return Promise.resolve([]);
      return wikiApiFetchJson('https://commons.wikimedia.org/w/api.php?action=query&titles='+encodeURIComponent(titleSlice.join('|'))+'&prop=imageinfo|categories&iiprop=url|size|mime|extmetadata&iiurlwidth=360&clshow=!hidden&cllimit=20&format=json&origin=*', HTTP_MS, wikiWaveSig).then(function(info) {
        var out = [];
        if (!info || !info.query || !info.query.pages) return out;
        var pages = Object.values(info.query.pages);
        shuffle(pages);
        for (var pi = 0; pi < pages.length && out.length < n; pi++) {
          var row = rowFromWikiPage(pages[pi], true);
          if (row) out.push(row);
        }
        return out;
      });
    }

    var win = mosaicBatch
      ? Math.min(50, poolTitles.length, Math.max(Math.min(n * 4, 50), 28))
      : Math.min(50, poolTitles.length, Math.max(Math.min(n * 3, 45), 22));
    var maxStart = Math.max(0, poolTitles.length - win);
    var start = maxStart === 0 ? 0 : randomInt0Through(maxStart);
    var sliceA = poolTitles.slice(start, start + win);
    var results = await collectFromTitles(sliceA);
    // Random window can be all filtered by rowFromWikiPage; mosaic: try another random slice before
    // defaulting to the relevance-ranked head (same “folio row” failure mode).
    if (!results.length && poolTitles.length && (start > 0 || sliceA.length < poolTitles.length)) {
      if (mosaicBatch && maxStart > 0) {
        var start2 = randomInt0Through(maxStart);
        if (start2 !== start) {
          results = await collectFromTitles(poolTitles.slice(start2, start2 + win));
        }
      }
      if (!results.length) {
        var sliceTop = poolTitles.slice(0, Math.min(win, poolTitles.length));
        results = await collectFromTitles(sliceTop);
      }
    }
    if (!results.length && poolTitles.length) {
      var sliceRel = poolTitles.slice(0, Math.min(28, poolTitles.length));
      results = await collectFromTitlesRelaxed(sliceRel);
    }

    if (results.length < n && _bulkDesperateRelax && poolTitles.length > win) {
      var startB = Math.min(maxStart, start + Math.max(1, Math.floor(win / 3)));
      if (startB === start && maxStart > 0) startB = (start + 1) % (maxStart + 1);
      var sliceB = poolTitles.slice(startB, startB + win);
      if (sliceB.length) {
        var more = await collectFromTitles(sliceB);
        for (var mi = 0; mi < more.length && results.length < n; mi++) {
          results.push(more[mi]);
        }
      }
    }

    shuffle(results);
    return results;
  } catch(e){ console.warn("fetchWikimedia error:", e.message||e); return []; }
}

/** MFA Boston has no stable public collections JSON API; scope Wikimedia Commons to MFA’s collection tree. */
async function fetchMfa(term, n) {
  return fetchWikimedia(term, n, { mfaCollectionsDeep: true, source: 'Museum of Fine Arts, Boston' });
}

async function fetchWikimediaCategory(category, n) {
  try {
    // Same photo/modern-content exclusions as fetchWikimedia
    var CAT_BAD_CATS = ['photographs taken','flickr','digital art','computer art','svg files',
      'screenshots','contemporary photographs','color photographs','black and white photographs',
      'photographs by','photos by','people by','portraits of','living people',
      'born ','died ','israeli people','jewish people','american people'];
    var CAT_BAD_NAMES = ['foto_','_foto_','photo_by_','foto_by_','portrait_of_','_sitting_',
      '_learning_','_reading_','_at_'];

    var url = 'https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:'+encodeURIComponent(category)+'&cmtype=file&cmlimit='+(n*4)+'&cmnamespace=6&format=json&origin=*';
    var d = await wikiApiFetchJson(url, HTTP_MS);
    if (!d || !d.query || !d.query.categorymembers) return [];
    // Only bitmap image filenames; pre-filter obvious photo filenames
    var members = d.query.categorymembers.filter(function(m){
      if (!/\.(jpg|jpeg|png|webp)$/i.test(m.title)) return false;
      var tl = m.title.toLowerCase();
      return !CAT_BAD_NAMES.some(function(b){ return tl.indexOf(b) !== -1; });
    });
    shuffle(members);
    if (!members.length) return [];
    var needWin = Math.min(members.length, Math.max(n * 4, 16));
    var maxStart = Math.max(0, members.length - needWin);
    var cStart = maxStart === 0 ? 0 : randomInt0Through(maxStart);
    var winMem = members.slice(cStart, cStart + needWin);
    var titles = winMem.slice(0, n * 3).map(function(m){return m.title;}).join('|');
    // Fetch categories alongside imageinfo so we can apply CAT_BAD_CATS filtering
    var info = await wikiApiFetchJson(
      'https://commons.wikimedia.org/w/api.php?action=query&titles='+encodeURIComponent(titles)+
      '&prop=imageinfo|categories&iiprop=url|size|mime|extmetadata&iiurlwidth=360&clshow=!hidden&cllimit=15&format=json&origin=*',
      HTTP_MS);
    var pages = (info.query && info.query.pages) ? Object.values(info.query.pages) : [];
    var results = [];
    pages.forEach(function(p){
      if (!p.imageinfo||!p.imageinfo[0]) return;
      var ii = p.imageinfo[0];
      if (!ii.url) return;
      // Skip non-bitmap formats
      var mime = (ii.mime||'').toLowerCase();
      if (mime.indexOf('svg') !== -1 || mime.indexOf('tiff') !== -1 ||
          mime.indexOf('pdf') !== -1 || mime.indexOf('djvu') !== -1) return;
      // Hi-res only (align with fetchWikimedia — many scans are sub-1000px)
      if (!ii.width || ii.width < (_bulkDesperateRelax ? 640 : 800)) return;
      // Category check — reject modern photography and portrait categories
      var cats = (p.categories||[]).map(function(c){ return c.title.toLowerCase(); });
      if (cats.some(function(c){ return CAT_BAD_CATS.some(function(b){ return c.indexOf(b) !== -1; }); })) return;
      var meta = ii.extmetadata||{};
      // Date filter: only use DateTimeOriginal (artwork creation date), not DateTime (scan date)
      var dateOrig = (meta.DateTimeOriginal&&meta.DateTimeOriginal.value)||'';
      var yr = dateOrig.match(/(19[6-9][0-9]|20[0-9][0-9])/);
      var wikiCatDateCutoff = _bulkDesperateRelax ? 1995 : 1960;
      if (yr && parseInt(yr[1]) > wikiCatDateCutoff) return;
      // Reliable thumbnail: prefer Wikimedia-generated thumb, fall back to Special:FilePath resize
      var fname_enc = encodeURIComponent((p.title||'').replace('File:','').replace(/ /g,'_'));
      var thumbUrl = (ii.thumburl && ii.thumburl !== ii.url)
        ? ii.thumburl
        : 'https://commons.wikimedia.org/wiki/Special:FilePath/'+fname_enc+'?width=360';
      if (thumbUrl && /upload\.wikimedia\.org\/wikipedia\/commons\/thumb\//i.test(thumbUrl)) {
        thumbUrl = thumbUrl.replace(/\/(\d{2,4})px-/, '/360px-');
      }
      var artist = cleanWikiMeta((meta.Artist&&meta.Artist.value)||'Unknown').slice(0,100);
      var desc = cleanWikiMeta((meta.ImageDescription&&meta.ImageDescription.value)||'').slice(0,200);
      results.push({
        title: (p.title||'').replace('File:','').replace(/\.[^.]+$/,'').replace(/_/g,' '),
        artist: artist,
        date: dateOrig.slice(0,50),
        source: 'Wikimedia Commons',
        description: desc,
        downloadUrl: wikimediaImageProxyUrl(ii.url),
        thumbnailUrl: wikimediaImageProxyUrl(thumbUrl),
        sourceUrl: 'https://commons.wikimedia.org/wiki/'+encodeURIComponent(p.title||'')
      });
    });
    return results.slice(0, n);
  } catch(e){console.warn("fetchWikimediaCategory error:",e.message||e);return [];}
}

async function fetchDPLA(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // DPLA API key expired. Use Europeana (Swedish/Nordic heritage collections)
  // as an alternative European aggregator that complements the German/Dutch sources.
  try {
    var eqD = normalizeEuropeanaQuery(term);
    if (!eqD) return [];
    // Rotate through Nordic/Baltic countries — latvia excluded (only 11 records)
    var countries = ['sweden','denmark','finland','estonia','norway','belgium'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var dplStart = Math.floor(Math.random() * 80) * n + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqD)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3)+'&start='+dplStart;
    var dpr = await fetchEuropeanaSearchJson(url);
    var d = { items: dpr.items };
    if (!d.items||!d.items.length) {
      var eqDs = shortenEuropeanaQuery(eqD, 6);
      if (eqDs !== eqD) {
        url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+encodeURIComponent(eqDs)
          +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
        dpr = await fetchEuropeanaSearchJson(url);
        d = { items: dpr.items };
      }
    }
    if (!d.items||!d.items.length) {
      // Fallback: broad Europeana with start offset for variety
      var start = Math.floor(Math.random() * 8) * n + 1;
      var d2r = await fetchEuropeanaSearchJson(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(eqD)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start
      );
      if (!d2r.items||!d2r.items.length) return [];
      d = { items: d2r.items };
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var dplaTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(dplaTit)) return;
      results.push({
        title: dplaTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (Nordic Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchDPLA error:",e.message||e);return [];}
}

async function fetchNGA(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // NGA JSON API is no longer available (404 as of 2025).
  // Use Europeana with Italian/Spanish heritage, which complements the Northern European sources.
  try {
    var eqN = normalizeEuropeanaQuery(term);
    if (!eqN) return [];
    // Rotate through Southern/Central European countries — portugal/czech_republic excluded (near-zero records)
    var countries = ['italy','greece','hungary','austria','romania','spain','belgium'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var ngaStart = Math.floor(Math.random() * 80) * n + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqN)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3)+'&start='+ngaStart;
    var ngr = await fetchEuropeanaSearchJson(url);
    var d = { items: ngr.items };
    if (!d.items||!d.items.length) {
      var eqNs = shortenEuropeanaQuery(eqN, 6);
      if (eqNs !== eqN) {
        url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+encodeURIComponent(eqNs)
          +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
        ngr = await fetchEuropeanaSearchJson(url);
        d = { items: ngr.items };
      }
    }
    if (!d.items||!d.items.length) {
      // Fallback: Europeana with different start offset
      var start = Math.floor(Math.random() * 12) * n + 1;
      var d2r = await fetchEuropeanaSearchJson(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(eqN)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start
      );
      if (!d2r.items||!d2r.items.length) return [];
      d = { items: d2r.items };
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var ngaTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(ngaTit)) return;
      results.push({
        title: ngaTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (European Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchNGA error:",e.message||e);return [];}
}
async function fetchEuropeana(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  var euWaveSig = opts.mosaicWaveSignal || null;
  try {
    var q0 = normalizeEuropeanaQuery(term);
    if (!q0) return [];
    if (europeanaQueryIsBad(q0)) return [];
    var pageRows = Math.min(100, Math.max(n * 10, 40));
    var euBump = opts.euStartBump != null ? (Math.abs(opts.euStartBump | 0) % 25001) : 0;
    /** Mosaic: wider random `start` so we are not always near the head of the ranked list. */
    var euStart = (mosaicBatch ? randomIntBelow(500) : randomIntBelow(160)) * Math.max(1, n)
      + randomIntBelow(Math.max(1, n * (mosaicBatch ? 8 : 3))) + 1 + euBump;
    var euSort = '';
    if (mosaicBatch) {
      var euSorts = ['score', 'timestamp_update desc', 'europeana_id'];
      euSort = '&sort=' + encodeURIComponent(euSorts[randomIntBelow(euSorts.length)]);
    }
    var urlPaged = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
      + encodeURIComponent(q0) + '&qf=TYPE:IMAGE&rows=' + pageRows + '&start=' + euStart + euSort;
    var res = await fetchEuropeanaSearchJson(urlPaged, undefined, euWaveSig);
    if (!res.httpOk && (res.status === 400 || res.status === 422)) {
      markEuropeanaBadQuery(q0, 180000);
    }
    if (!res.items || !res.items.length || !res.httpOk) {
      var qTry = q0.split(/\s+/).length > 6 ? shortenEuropeanaQuery(q0, 6) : q0;
      if (qTry !== q0) {
        if (europeanaQueryIsBad(qTry)) return [];
        urlPaged = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
          + encodeURIComponent(qTry) + '&qf=TYPE:IMAGE&rows=' + pageRows + '&start=' + euStart;
        res = await fetchEuropeanaSearchJson(urlPaged, undefined, euWaveSig);
        if (!res.httpOk && (res.status === 400 || res.status === 422)) {
          markEuropeanaBadQuery(qTry, 180000);
        }
      }
    }
    // If Europeana is rejecting the query shape, don't keep retrying variants that will 400.
    if (!res.httpOk && (res.status === 400 || res.status === 422)) return [];

    if (!res.items || !res.items.length) {
      var euFbStart = mosaicBatch
        ? (randomIntBelow(800) * pageRows + randomIntBelow(Math.max(1, pageRows * 6)) + 1 + euBump)
        : 1;
      var urlNoStart = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
        + encodeURIComponent(q0) + '&qf=TYPE:IMAGE&rows=' + pageRows + (mosaicBatch ? '&start=' + euFbStart : '');
      res = await fetchEuropeanaSearchJson(urlNoStart, undefined, euWaveSig);
    }
    if ((!res.items || !res.items.length) && q0.split(/\s+/).length > 4) {
      var qShort = shortenEuropeanaQuery(q0, 5);
      if (qShort !== q0) {
        if (europeanaQueryIsBad(qShort)) return [];
        var euShortStart = mosaicBatch
          ? (randomIntBelow(800) * pageRows + randomIntBelow(Math.max(1, pageRows * 6)) + 1 + euBump)
          : 1;
        var urlShort = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
          + encodeURIComponent(qShort) + '&qf=TYPE:IMAGE&rows=' + pageRows + (mosaicBatch ? '&start=' + euShortStart : '');
        res = await fetchEuropeanaSearchJson(urlShort, undefined, euWaveSig);
        if (!res.httpOk && (res.status === 400 || res.status === 422)) {
          markEuropeanaBadQuery(qShort, 180000);
          return [];
        }
      }
    }
    if (!res.items || !res.items.length) return [];
    var d = { items: res.items };
    var items = d.items.filter(function(i){
      return i.edmIsShownBy && i.edmIsShownBy[0] && isUsableEuropeanaImageUrl(i.edmIsShownBy[0]);
    });
    shuffle(items);
    var results = [];
    // Scan shuffled items until we have n usable rows (year filter drops many); do not slice before filtering.
    for (var i = 0; i < items.length && results.length < n; i++) {
      var item = items[i];
      var yr = String((item.year && item.year[0]) || '').match(/(19[3-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax && !opts.mosaicBatch) continue;
      if (opts.mosaicBatch) {
        var euTit = String((item.title && item.title[0]) || '').toLowerCase();
        if (/(manuscript|folio|parchment|codex|missal|psalter|breviary|ledger|notarial|vellum)/i.test(euTit) && randomIntBelow(10) < 7) {
          continue;
        }
        if (/(^|[^\w])(map|maps|atlas|mappa mundi|portolan|cartograph|sea chart|nautical chart|world map|city map|topographic|choropleth|survey map|carte|karte|geograph|planisphere|plan de|plan du|ichnograph|celestial chart|star atlas|astronomical chart)([^\w]|$)/i.test(euTit)) {
          continue;
        }
      }
      results.push({
        title: (item.title && item.title[0]) || 'Untitled',
        artist: (item.dcCreator && item.dcCreator[0]) || 'Unknown',
        date: (item.year && item.year[0]) || '',
        source: 'Europeana',
        description: '',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid || ''
      });
    }
    return results;
  } catch (e) { console.warn("fetch error:", e.message || e); return []; }
}


async function fetchWalters(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Walters Art Museum API was retired (404). Replaced with Victoria & Albert Museum
  // — 1.8M objects, strong decorative arts, manuscripts, prints. Free JSON API, no key.
  try {
    var q = (term || '').trim();
    if (!q) return [];
    // V&A rejects page_size > 100 (422). Requesting `page` beyond the last page also returns 422 — do not
    // randomize page up-front (was a major source of empty [] + apiHttpTrace 422 spam on section-wide runs).
    var pageSize = Math.min(100, Math.max(12, n * 3));
    var base = 'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(q)
      +'&images_exist=1&page_size='+pageSize;
    async function vaJson(pageNum) {
      var r = await fetchWithTimeout(base + '&page=' + pageNum, HTTP_MS);
      if (!r.ok) return null;
      return r.json();
    }
    var d = await vaJson(1);
    if (!d || !d.records || !d.records.length) return [];
    var items = d.records.filter(function(o){ return o._primaryImageId; });
    var pages = (d.info && d.info.pages) ? d.info.pages : 1;
    if (items.length < n && pages > 1) {
      var d2 = await vaJson(2);
      if (d2 && d2.records && d2.records.length) {
        items = items.concat(d2.records.filter(function(o){ return o._primaryImageId; }));
      }
    }
    shuffle(items);
    var vaResults = [];
    items.slice(0,n*2).forEach(function(o){
      if (vaResults.length >= n) return;
      if (mosaicBatch && mosaicBatchMapTitle(o._primaryTitle||'')) return;
      var imgId = o._primaryImageId||'';
      var thumb = 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/!1200,1200/0/default.jpg';
      var full  = 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/max/0/default.jpg';
      var maker = (o._primaryMaker&&o._primaryMaker.name) || 'Unknown';
      vaResults.push({
        title: o._primaryTitle||'Untitled',
        artist: maker,
        date: o._primaryDate||'',
        source: 'Victoria & Albert Museum',
        description: o.objectType||'',
        downloadUrl: full,
        thumbnailUrl: thumb,
        sourceUrl: 'https://collections.vam.ac.uk/item/'+o.systemNumber
      });
    });
    return vaResults;
  } catch(e){console.warn("fetchWalters error:",e.message||e);return [];}
}

async function fetchBHL(term, n) {
  // BHL API requires registration. Use Open Library instead — 20M+ books,
  // cover images freely available, no key required.
  // Bias toward illustration keywords (still covers, but fewer random spines).
  try {
    var bhlPage = Math.floor(Math.random()*6)+1;
    var url = 'https://openlibrary.org/search.json?q='+encodeURIComponent(term)
      +'+illustrated+illustration&has_fulltext=true&limit='+(n*4)+'&page='+bhlPage
      +'&fields=key,title,author_name,first_publish_year,cover_i';
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.docs||!d.docs.length) {
      url = 'https://openlibrary.org/search.json?q='+encodeURIComponent(term)
        +'+illustrated&has_fulltext=true&limit='+(n*4)+'&page='+bhlPage
        +'&fields=key,title,author_name,first_publish_year,cover_i';
      d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    }
    if (!d.docs||!d.docs.length) return [];
    var items = d.docs.filter(function(o){
      return o.cover_i;
    });
    shuffle(items);
    var olCap = Math.max(1, Math.round(n * 0.45));
    return items.slice(0, olCap).map(function(o){
      var coverId = o.cover_i;
      var thumb = 'https://covers.openlibrary.org/b/id/'+coverId+'-M.jpg';
      var full  = 'https://covers.openlibrary.org/b/id/'+coverId+'-L.jpg';
      var yr = String(o.first_publish_year||'');
      // Skip modern books
      if (yr && parseInt(yr) > 1930) return null;
      return {
        title: o.title||'Untitled',
        artist: (o.author_name&&o.author_name[0])||'Unknown',
        date: yr,
        source: 'Open Library',
        description: 'Historical book cover (Open Library)',
        downloadUrl: full,
        thumbnailUrl: thumb,
        sourceUrl: 'https://openlibrary.org'+o.key
      };
    }).filter(Boolean);
  } catch(e){console.warn("fetchBHL error:",e.message||e);return [];}
}

async function fetchFlickrCommons(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Flickr Commons — 100+ cultural institutions, no known copyright
  // Flickr's `text=` parameter is an OR across all words, so "astral plane illustration"
  // would match aircraft photos (containing "plane") or anything with "illustration".
  // Wrapping multi-word terms in double-quotes forces an exact phrase search, which is
  // far more precise.  If the quoted search returns nothing we fall back to unquoted.
  try {
    var fPage = Math.floor(Math.random()*8)+1; // pages 1-8
    var termClean = String(term || '').replace(/"/g, '').trim();
    // Use phrase search for multi-word terms to prevent single-word false-positives
    var phraseQ = termClean.indexOf(' ') !== -1 ? '"' + termClean + '"' : termClean;
    var flickrUrl = function(q, page) {
      return 'https://api.flickr.com/services/rest/?method=flickr.photos.search'
        + '&api_key=3e7cc266ae2b0e0d78e279ce8e361736'
        + '&text=' + encodeURIComponent(q)
        + '&license=7,8&is_commons=1&content_type=1&media=photos'
        + '&per_page=' + (n * 3)
        + (page ? '&page=' + page : '')
        + '&format=json&nojsoncallback=1&extras=url_o,url_b,url_c,url_z,owner_name,date_taken,description';
    };
    var d = await fetchWithTimeout(flickrUrl(phraseQ, fPage), HTTP_MS).then(function(r) { return r.json(); });
    if (!d.photos || !d.photos.photo || !d.photos.photo.length) {
      // retry page 1 with phrase search
      d = await fetchWithTimeout(flickrUrl(phraseQ, 0), HTTP_MS).then(function(r) { return r.json(); });
    }
    if ((!d.photos || !d.photos.photo || !d.photos.photo.length) && phraseQ !== termClean) {
      // phrase search yielded nothing → fall back to unquoted (allows broader matching)
      d = await fetchWithTimeout(flickrUrl(termClean, fPage), HTTP_MS).then(function(r) { return r.json(); });
      if (!d.photos || !d.photos.photo || !d.photos.photo.length)
        d = await fetchWithTimeout(flickrUrl(termClean, 0), HTTP_MS).then(function(r) { return r.json(); });
    }
    if (!d.photos||!d.photos.photo||!d.photos.photo.length) return [];
    var BAD_FLICKR = ['portrait of','photograph of','photo of','picture of','modern','contemporary','1940','1950','1960','1970','1980','1990','2000','2001','2002','2003','2004','2005','2006','2007','2008','2009','2010'];
    var items = d.photos.photo.filter(function(p){
      if (!(p.url_b||p.url_o||p.url_c)) return false;
      var titleLower = (p.title||'').toLowerCase();
      if (BAD_FLICKR.some(function(b){ return titleLower.indexOf(b)!==-1; })) return false;
      // Reject photos taken after 1930
      if (p.datetaken) {
        var yr = parseInt(String(p.datetaken).slice(0,4));
        if (yr > 1930) return false;
      }
      return true;
    }); shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(p){
      if (mosaicBatch && mosaicBatchMapTitle(p.title||'')) return;
      var full = p.url_o||p.url_b||p.url_c||p.url_z||'';
      var thumb = p.url_z||p.url_c||full;
      results.push({title:p.title||'Untitled',artist:p.ownername||'Unknown',date:p.datetaken?p.datetaken.slice(0,4):'',source:'Flickr Commons',description:(p.description&&p.description._content||'').slice(0,200),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://www.flickr.com/photos/'+p.owner+'/'+p.id});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchSmithsonian(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Smithsonian Institution - 21 museums including Freer Gallery (Asian art).
  // DEMO_KEY is permanently rate-limited; using Wellcome Collection API as a rich
  // medical/science/art alternative with strong overlap with Smithsonian subject matter.
  try {
    var siStart = Math.floor(Math.random()*8)*n; // random start offset
    var siUrl = function(start) {
      return 'https://api.si.edu/openaccess/api/v1.0/search?q='+encodeURIComponent(term)
        +'&rows='+(n*4)+'&start='+start+'&online_media_type=Images&api_key=DEMO_KEY';
    };
    async function siGet(start) {
      await siCooldownWait();
      var delays = [4500, 10000, 17000];
      var attempt = 0;
      var r = await siRateLimit(function() {
        return fetchWithTimeout(siUrl(start), HTTP_MS, JSON_ACCEPT);
      });
      while (r && r.status === 429 && attempt < delays.length) {
        _siOn429();
        _siCooldownUntil = Math.max(_siCooldownUntil, Date.now() + 38000 + attempt * 9000);
        await new Promise(function(res) { setTimeout(res, delays[attempt]); });
        attempt++;
        await siCooldownWait();
        r = await siRateLimit(function() {
          return fetchWithTimeout(siUrl(start), HTTP_MS, JSON_ACCEPT);
        });
      }
      if (r && r.status === 429) {
        _siOn429();
        _siCooldownUntil = Math.max(_siCooldownUntil, Date.now() + 65000);
        return null;
      }
      if (!r || !r.ok) return null;
      return r.json();
    }
    var d = await siGet(siStart);
    if (!d || !d.response || !d.response.rows || !d.response.rows.length) {
      d = await siGet(0);
    }
    if (d && d.response && d.response.rows && d.response.rows.length) {
      var items = d.response.rows; shuffle(items);
      var results = [];
      items.forEach(function(row){
        if (results.length>=n) return;
        try {
          var objType = (row.content&&row.content.indexedStructured&&row.content.indexedStructured.object_type||[]).join(' ').toLowerCase();
          if (objType && (objType.indexOf('book')!==-1||objType.indexOf('photograph')!==-1||objType.indexOf('document')!==-1||objType.indexOf('publication')!==-1)) return;
          var media = row.content&&row.content.descriptiveNonRepeating&&row.content.descriptiveNonRepeating.online_media;
          if (!media||!media.media||!media.media.length) return;
          var imgs = media.media.filter(function(m){return m.content&&/\.(jpg|jpeg|png)/i.test(m.content);});
          if (!imgs.length) imgs = media.media.filter(function(m){return m.content&&m.content.indexOf('http')===0;});
          if (!imgs.length) return;
          var full = imgs[0].content;
          var thumb = (imgs[0].thumbnail&&imgs[0].thumbnail.url)||imgs[0].thumbnail||full;
          var desc = row.content&&row.content.freetext&&row.content.freetext.notes&&row.content.freetext.notes[0]&&row.content.freetext.notes[0].content||'';
          if (mosaicBatch && mosaicBatchMapTitle(row.title||'')) return;
          results.push({title:row.title||'Untitled',artist:'Unknown',date:'',source:'Smithsonian',description:desc.slice(0,200),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://www.si.edu/object/'+row.id});
        } catch(e){}
      });
      if (results.length) return results;
    }
    // Fallback: Europeana Belgium/Netherlands when DEMO_KEY is rate-limited
    var eqSi = normalizeEuropeanaQuery(term);
    if (!eqSi) return [];
    var fallbackCountries = ['belgium','netherlands','luxembourg'];
    var fc = fallbackCountries[Math.floor(Math.random()*fallbackCountries.length)];
    var euUrlA = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqSi)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+fc+'&rows='+(n*3);
    var erA = await fetchEuropeanaSearchJson(euUrlA);
    var euItems = erA.items;
    if (!euItems.length && eqSi.split(/\s+/).length > 5) {
      var eqShort = shortenEuropeanaQuery(eqSi, 5);
      if (eqShort !== eqSi) {
        euUrlA = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+encodeURIComponent(eqShort)
          +'&qf=TYPE:IMAGE&qf=COUNTRY:'+fc+'&rows='+(n*3);
        erA = await fetchEuropeanaSearchJson(euUrlA);
        euItems = erA.items;
      }
    }
    if (!euItems.length) {
      var start2 = Math.floor(Math.random()*15)*n+1;
      var euUrlB = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
        + encodeURIComponent(shortenEuropeanaQuery(eqSi, 6)) + '&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start2;
      var erB = await fetchEuropeanaSearchJson(euUrlB);
      euItems = erB.items;
    }
    if (!euItems.length) return [];
    var eu = { items: euItems };
    var eitems = eu.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(eitems);
    var esiResults = [];
    eitems.slice(0,n).forEach(function(item){
      var siTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(siTit)) return;
      esiResults.push({
        title: siTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (Benelux Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return esiResults;
  } catch(e){console.warn("fetchSmithsonian error:",e.message||e);return [];}
}

async function fetchMIA(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Minneapolis Institute of Art - strong Asian, African, Islamic collections
  // Note: the `filters=` query param causes 500 on their API; filter client-side instead
  try {
    var mFrom = Math.floor(Math.random()*8)*n; // random offset: 0, n, 2n … 7n
    var d = await fetchWithTimeout(
      'https://search.artsmia.org/'+encodeURIComponent(term)+'?size='+(n*4)+'&from='+mFrom,
      HTTP_MS).then(function(r){ return r.json(); });
    if (!d.hits||!d.hits.hits||!d.hits.hits.length)
      d = await fetchWithTimeout('https://search.artsmia.org/'+encodeURIComponent(term)+'?size='+(n*4), HTTP_MS).then(function(r){ return r.json(); });
    if (!d.hits||!d.hits.hits||!d.hits.hits.length) return [];
    var items = d.hits.hits.filter(function(h){
      var s = h._source||{};
      // Must have image:valid, no copyright, AND the CDN fields needed to build image URLs
      return s.image === 'valid' && !s.image_copyright &&
             s.Cache_Location && s.Primary_RenditionNumber;
    });
    shuffle(items);
    var miaResults = [];
    items.slice(0,n).forEach(function(h){
      var src = h._source||{};
      if (mosaicBatch && mosaicBatchMapTitle(src.title||'')) return;
      // Build URL using the new img.artsmia.org CDN (discovered from image-cdn.js in artsmia/art repo)
      // Pattern: https://img.artsmia.org/web_objects_cache/{Cache_Location}/{fileBase}_{size}.jpg
      var cachePath = (src.Cache_Location||'').replace(/\\/g, '/');
      var fileBase  = (src.Primary_RenditionNumber||'').replace(/\.jpg$/i, '');
      var cdnBase   = 'https://img.artsmia.org/web_objects_cache/';
      var fullUrl   = cdnBase + cachePath + '/' + fileBase + '_800.jpg';
      var thumbUrl  = cdnBase + cachePath + '/' + fileBase + '_400.jpg';
      miaResults.push({
        title: src.title||'Untitled',
        artist: src.artist||src.attribution||'Unknown',
        date: src.dated||'',
        source: 'Minneapolis Institute of Art',
        description: (src.medium||'')+(src.department?' · '+src.department:''),
        downloadUrl: fullUrl,
        thumbnailUrl: thumbUrl,
        sourceUrl: 'https://collections.artsmia.org/art/'+src.id
      });
    });
    return miaResults;
  } catch(e){console.warn("fetchMIA error:",e.message||e);return [];}
}

async function fetchSMK(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // SMK - National Gallery of Denmark - strong European masters, CC0
  try {
    var smkOffset = Math.floor(Math.random()*8)*n;
    var d = await fetchWithTimeout('https://api.smk.dk/api/v1/art/search/?keys='+encodeURIComponent(term)+'&has_image=true&public_domain=true&language=en&rows='+(n*3)+'&offset='+smkOffset, HTTP_MS).then(function(r){return r.json();});
    if (!d.items||!d.items.length)
      d = await fetchWithTimeout('https://api.smk.dk/api/v1/art/search/?keys='+encodeURIComponent(term)+'&has_image=true&public_domain=true&language=en&rows='+(n*3), HTTP_MS).then(function(r){return r.json();});
    if (!d.items||!d.items.length) return [];
    // Use items that have a direct image URL or iiif id
    var items = d.items.filter(function(o){
      return (o.image_iiif_id||o.iiif_id||o.image_thumbnail||o.image_native);
    }); shuffle(items);
    var smkResults = [];
    items.slice(0,n).forEach(function(o){
      // SMK IIIF: correct path is /iiif/jp2/ID/full/!1024,1024/0/default.jpg
      var iiif = o.image_iiif_id||o.iiif_id||'';
      var full, thumb;
      if (o.image_native) {
        full  = o.image_native;
        thumb = o.image_thumbnail||o.image_native;
      } else if (iiif) {
        full  = 'https://iip.smk.dk/iiif/jp2/'+iiif+'/full/max/0/default.jpg';
        thumb = 'https://iip.smk.dk/iiif/jp2/'+iiif+'/full/!1200,1200/0/default.jpg';
      } else {
        full = thumb = '';
      }
      if (!full) return;
      var smkTit = (o.titles&&o.titles[0]&&o.titles[0].title)||'Untitled';
      if (mosaicBatch && mosaicBatchMapTitle(smkTit)) return;
      var artist = o.artist&&o.artist.length ? o.artist[0] : 'Unknown';
      smkResults.push({title:smkTit,artist:artist,date:o.production_date&&o.production_date[0]&&o.production_date[0].period||'',source:'SMK (National Gallery of Denmark)',description:(o.object_names&&o.object_names[0]&&o.object_names[0].name||'')+(o.techniques&&o.techniques.length?' · '+o.techniques[0]:''),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://open.smk.dk/artwork/image/'+o.object_number});
    });
    return smkResults;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchDigitalNZ(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // DigitalNZ API key invalid. Using Europeana Germany at a different page offset
  // to complement fetchBSB, plus a Europeana broad fallback.
  try {
    var eqZ = normalizeEuropeanaQuery(term);
    if (!eqZ) return [];
    // Germany has 100k+ records; spread widely to avoid overlap with BSB/Harvard.
    var start = Math.floor(Math.random() * 150) * n + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqZ)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+start;
    var dzr = await fetchEuropeanaSearchJson(url);
    var d = { items: dzr.items };
    if (!d.items||!d.items.length) {
      var eqZs = shortenEuropeanaQuery(eqZ, 6);
      if (eqZs !== eqZ) {
        url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+encodeURIComponent(eqZs)
          +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+start;
        dzr = await fetchEuropeanaSearchJson(url);
        d = { items: dzr.items };
      }
    }
    if (!d.items||!d.items.length) {
      // Fallback: Europeana Rijksmuseum (Netherlands - different from COUNTRY:germany)
      var d2r = await fetchEuropeanaSearchJson(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(eqZ)+'&qf=TYPE:IMAGE&qf=DATA_PROVIDER:"Rijksmuseum"&rows='+(n*3)
      );
      if (!d2r.items||!d2r.items.length) return [];
      d = { items: d2r.items };
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var dnzTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(dnzTit)) return;
      results.push({
        title: dnzTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'German Collections (BSB)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchDigitalNZ error:",e.message||e);return [];}
}

async function fetchScienceHistory(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Science History Institute site is timing out. Replaced with V&A science/chemistry
  // objects — the Science Museum Group also included in V&A API scope.
  try {
    var q = (term || '').trim();
    if (!q) return [];
    // V&A rejects page_size > 100 with HTTP 422; invalid/out-of-range `page` returns 422 — always start at page 1.
    var vPageSize = Math.min(100, Math.max(12, n * 3));
    async function vaGet(url) {
      var r = await fetchWithTimeout(url, HTTP_MS);
      if (!r.ok) return null;
      return r.json();
    }
    var bookUrl = 'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(q)
      +'&images_exist=1&page_size='+vPageSize+'&kw_object_type=book&page=1';
    var d = await vaGet(bookUrl);
    if (!d || !d.records || !d.records.length) {
      d = await vaGet('https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(q)
        +'&images_exist=1&page_size='+vPageSize+'&page=1');
    }
    // Also try without kw_object_type for broader results (page 1 only).
    var d2 = await vaGet(
      'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(q+' illustration')
      +'&images_exist=1&page_size='+Math.min(100, n * 2)+'&page=1'
    );
    var combined = (d && d.records ? d.records : []).concat(d2 && d2.records ? d2.records : []);
    var items = combined.filter(function(o){ return o._primaryImageId; });
    // Dedupe by systemNumber
    var seen = {};
    items = items.filter(function(o){
      if (seen[o.systemNumber]) return false;
      seen[o.systemNumber] = true;
      return true;
    });
    shuffle(items);
    var shResults = [];
    items.slice(0,n).forEach(function(o){
      if (mosaicBatch && mosaicBatchMapTitle(o._primaryTitle||'')) return;
      var imgId = o._primaryImageId||'';
      shResults.push({
        title: o._primaryTitle||'Untitled',
        artist: (o._primaryMaker&&o._primaryMaker.name)||'Unknown',
        date: o._primaryDate||'',
        source: 'Victoria & Albert Museum (Science)',
        description: o.objectType||'',
        downloadUrl: 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/max/0/default.jpg',
        thumbnailUrl: 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/!1200,1200/0/default.jpg',
        sourceUrl: 'https://collections.vam.ac.uk/item/'+o.systemNumber
      });
    });
    return shResults;
  } catch(e){console.warn("fetchScienceHistory error:",e.message||e);return [];}
}

async function fetchPolona(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Polona - National Digital Library of Poland - manuscripts, prints, maps
  // polona.pl/api was retired; use polona2.pl/api which has the same content.
  try {
    // API returns 400 when size > 100.
    var polonaSize = Math.min(100, Math.max(12, n * 3));
    var polonaFrom = Math.floor(Math.random()*8)*n;
    var d = await fetchWithTimeout(
      'https://polona2.pl/api/entities/?query='+encodeURIComponent(term)
      +'&size='+polonaSize+'&from='+polonaFrom,
      HTTP_MS).then(function(r){ return r.json(); });
    if (!(d.hits&&d.hits.length)) d = await fetchWithTimeout(
      'https://polona2.pl/api/entities/?query='+encodeURIComponent(term)+'&size='+polonaSize,
      HTTP_MS).then(function(r){ return r.json(); });
    var hits = d.hits || [];
    if (!hits.length) return [];
    var items = hits.filter(function(h){
      return h.main_scan && h.main_scan.thumbnails && h.main_scan.thumbnails.length;
    });
    shuffle(items);
    return items.slice(0,n).map(function(h){
      var scan = h.main_scan;
      // Largest thumbnail: type=huge (800px)
      var thumbs = scan.thumbnails||[];
      var huge   = thumbs.filter(function(t){ return t.url&&t.url.indexOf('huge')!==-1; })[0];
      var large  = thumbs.filter(function(t){ return t.url&&t.url.indexOf('large')!==-1; })[0];
      var small  = thumbs[0];
      var thumb  = (huge||large||small||{}).url||'';
      // Full JPEG from resources
      var resources = scan.resources||[];
      var jpgRes = resources.filter(function(r){ return r.mime==='image/jpeg' && r.downloadable; })[0];
      var full   = jpgRes ? jpgRes.url : thumb;
      if (!thumb) return null;
      // Polona's image hosts commonly 403 on hotlink; same-origin /proxy keeps thumbnails + downloads reliable.
      var thumbUi = proxyImageUrl(thumb);
      var fullUi = full ? proxyImageUrl(full) : thumbUi;
      var slug = h.slug ? String(h.slug).trim() : '';
      var id = h.id ? String(h.id).trim() : '';
      var itemUrl = (slug && id) ? ('https://polona.pl/item/' + encodeURIComponent(slug) + ',' + encodeURIComponent(id) + '/') : ('https://polona.pl/');
      if (mosaicBatch && mosaicBatchMapTitle(h.title||'')) return null;
      return {
        title: h.title||'Untitled',
        artist: (h.creator_name&&h.creator_name[0])||'Unknown',
        date: h.date_descriptive||String(h.date||''),
        source: 'Polona (National Library of Poland)',
        description: (Array.isArray(h.subject) ? h.subject.join(', ') : (h.subject||'')),
        downloadUrl: fullUi,
        thumbnailUrl: thumbUi,
        sourceUrl: itemUrl
      };
    }).filter(Boolean);
  } catch(e){console.warn("fetchPolona error:",e.message||e);return [];}
}

async function fetchBSB(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // BSB search API was retired (404). Use Europeana filtered to German-speaking
  // institutions, which indexes Bayerische Staatsbibliothek, German museums, etc.
  // Post-filter: COUNTRY:germany still surfaces mis-tagged Nordic items — drop obvious non-German providers.
  var BSB_EXCLUDE_DATAPROVIDER = /\bDanish\b|\bDenmark\b|\bDanmarks\b|\bSwedish\b|\bSweden\b|\bNorwegian\b|\bNorway\b|\bFinnish\b|\bFinland\b|\bIceland(ic)?\b|\bNational Museum of Denmark\b|\bKulturstyrelsen\b|\bStatens Museum\b|\bsmk\.dk\b|\bkb\.dk\b|\bnatmus\.dk\b|\blouisiana\.dk\b/i;
  try {
    // Germany has 100k+ Europeana records; large random offset keeps each call fresh.
    var bsbStart = Math.floor(Math.random() * 150) * n;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+(bsbStart+1);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
        +'&reusability=open&media=true&query='+encodeURIComponent(term)
        +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3);
      d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    }
    if (!d.items||!d.items.length) return [];
    var items = d.items.filter(function(i){
      if (!i.edmIsShownBy || !i.edmIsShownBy[0] || !isUsableEuropeanaImageUrl(i.edmIsShownBy[0])) return false;
      var dp = (i.dataProvider && i.dataProvider[0]) || '';
      if (BSB_EXCLUDE_DATAPROVIDER.test(dp)) return false;
      return true;
    });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var bsbTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(bsbTit)) return;
      results.push({
        title: bsbTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'German Collections (BSB)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchBSB error:",e.message||e);return [];}
}


async function fetchFinna(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Finna - Finnish archives, libraries and museums aggregator
  // 9M records, CORS open, no key required
  try {
    // Per Finna API, limit > 100 returns HTTP 400.
    var finnaLimit = Math.min(100, Math.max(10, n * 3));
    var finnaPage = Math.floor(Math.random()*6)+1; // pages 1-6
    var url = 'https://api.finna.fi/v1/search?lookfor='+encodeURIComponent(term)
      +'&type=AllFields&filter[]=~format:0/Image/'
      +'&limit='+finnaLimit+'&page='+finnaPage+'&field[]=title&field[]=authors&field[]=year'
      +'&field[]=images&field[]=id&field[]=summary&field[]=onlineURLs';
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){return r.json();});
    if (!d.records||!d.records.length) {
      url = 'https://api.finna.fi/v1/search?lookfor='+encodeURIComponent(term)
        +'&type=AllFields&filter[]=~format:0/Image/'
        +'&limit='+finnaLimit+'&field[]=title&field[]=authors&field[]=year'
        +'&field[]=images&field[]=id&field[]=summary&field[]=onlineURLs';
      d = await fetchWithTimeout(url, HTTP_MS).then(function(r){return r.json();});
    }
    if (!d.records||!d.records.length) return [];
    var items = d.records.filter(function(r){
      return (r.onlineURLs&&r.onlineURLs.length) || (r.images&&r.images.length);
    });
    shuffle(items);
    return items.slice(0,n).map(function(r){
      // Prefer onlineURLs (source institution full-res) over the cover thumbnail
      var hiResUrl = null;
      if (r.onlineURLs && r.onlineURLs.length) {
        var imgLink = r.onlineURLs.find(function(u){ return u.url && /\.(jpg|jpeg|png|tif)/i.test(u.url); });
        if (imgLink) hiResUrl = imgLink.url;
      }
      var imgPath = r.images && r.images[0] ? r.images[0] : '';
      var coverUrl = imgPath ? (imgPath.indexOf('http')===0 ? imgPath : 'https://api.finna.fi'+imgPath) : null;
      // Use hi-res URL if available; fall back to cover (skip if neither)
      var imgUrl = hiResUrl || coverUrl;
      if (!imgUrl) return null;
      var finnaTit = (Array.isArray(r.title)?r.title[0]:r.title)||'Untitled';
      if (mosaicBatch && mosaicBatchMapTitle(finnaTit)) return null;
      var author = r.authors && r.authors.main ? Object.keys(r.authors.main)[0] : 'Unknown';
      return {
        title: finnaTit,
        artist: author,
        date: r.year||'',
        source: 'Finna (Finnish Heritage)',
        description: (r.summary&&r.summary[0])||'',
        downloadUrl: imgUrl,
        thumbnailUrl: imgUrl,
        sourceUrl: 'https://www.finna.fi/Record/'+encodeURIComponent(r.id)
      };
    }).filter(Boolean);
  } catch(e){console.warn("fetchFinna error:",e.message||e);return [];}
}


async function fetchRISD(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // RISD Museum API is broken (PHP/Drupal server error as of 2026).
  // Replaced with Europeana Czech Republic / Hungary / Poland / Slovakia —
  // Central European heritage that complements the Western/Nordic sources.
  try {
    var eqR = normalizeEuropeanaQuery(term);
    if (!eqR) return [];
    // czech_republic returns 0 records in Europeana — replaced with working codes
    var countries = ['romania','hungary','poland','slovakia','slovenia','croatia','austria'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var risdStart = Math.floor(Math.random() * 80) * n + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqR)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3)+'&start='+risdStart;
    var risr = await fetchEuropeanaSearchJson(url);
    var d = { items: risr.items };
    if (!d.items||!d.items.length) {
      var eqRs = shortenEuropeanaQuery(eqR, 6);
      if (eqRs !== eqR) {
        url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+encodeURIComponent(eqRs)
          +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
        risr = await fetchEuropeanaSearchJson(url);
        d = { items: risr.items };
      }
    }
    if (!d.items||!d.items.length) {
      // Fallback: broad Europeana at a large random offset
      var start = Math.floor(Math.random()*20)*n+1;
      var d2r = await fetchEuropeanaSearchJson(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(eqR)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start
      );
      if (!d2r.items||!d2r.items.length) return [];
      d = { items: d2r.items };
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var risdTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(risdTit)) return;
      results.push({
        title: risdTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (Central European Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchRISD error:",e.message||e);return [];}
}


async function fetchOpenverse(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  // Openverse API is behind Cloudflare bot protection (403). Replaced with
  // Europeana broad search — returns diverse European cultural heritage images.
  try {
    var eqO = normalizeEuropeanaQuery(term);
    if (!eqO) return [];
    // Rotate across countries to get variety across searches
    var countries = ['netherlands','italy','belgium','austria','sweden','denmark','greece','romania'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var ovStart = Math.floor(Math.random() * 80) * n + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(eqO)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3)+'&start='+ovStart;
    var ovr = await fetchEuropeanaSearchJson(url);
    var d = { items: ovr.items };
    if (!d.items||!d.items.length) {
      var eqOs = shortenEuropeanaQuery(eqO, 6);
      if (eqOs !== eqO) {
        url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
          +'&reusability=open&media=true&query='+encodeURIComponent(eqOs)
          +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
        ovr = await fetchEuropeanaSearchJson(url);
        d = { items: ovr.items };
      }
    }
    if (!d.items||!d.items.length) {
      // Fallback: try United Kingdom
      var d2r = await fetchEuropeanaSearchJson(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
        + encodeURIComponent(eqO) + '&qf=TYPE:IMAGE&qf=COUNTRY:united_kingdom&rows=' + (n * 3)
      );
      if (!d2r.items||!d2r.items.length) return [];
      d = { items: d2r.items };
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      var ovTit = String((item.title&&item.title[0])||'');
      if (mosaicBatch && mosaicBatchMapTitle(ovTit)) return;
      results.push({
        title: ovTit||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana ('+(item.dataProvider&&item.dataProvider[0]||country)+')',
        description: '',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){ console.warn("fetchOpenverse error:", e.message||e); return []; }
}

/** Pick a real page-scan JPEG from IA /metadata/.../files (hardcoded page/n1_w1200.jpg often 404s). */
function pickInternetArchivePageImage(resultFiles) {
  if (!Array.isArray(resultFiles) || !resultFiles.length) return '';
  var pageW = [];
  var i, f, name, m;
  for (i = 0; i < resultFiles.length; i++) {
    f = resultFiles[i];
    name = f.name || '';
    m = /^page\/n(\d+)_w(\d+)\.jpg$/i.exec(name);
    if (m) pageW.push({ n: parseInt(m[1], 10), w: parseInt(m[2], 10), name: name });
  }
  if (pageW.length) {
    // Deprioritize n0–n2 (copyright/title/cover-like); prefer n4–n12 interior plates when available.
    function iaPageScore(num) {
      if (num === 0) return 1000;
      if (num === 1) return 500;
      if (num === 2) return 200;
      if (num >= 4 && num <= 12) return 0 + num * 0.01;
      if (num === 3) return 50;
      return 100 + num;
    }
    pageW.sort(function(a, b) {
      var d = iaPageScore(a.n) - iaPageScore(b.n);
      if (d !== 0) return d;
      return b.w - a.w;
    });
    return pageW[0].name;
  }
  var pageAny = resultFiles.filter(function(f) {
    var nm = (f.name || '').toLowerCase();
    return /^page\//.test(nm) && /\.(jpg|jpeg|png)$/i.test(nm) && nm.indexOf('thumb') === -1;
  });
  if (pageAny.length) {
    pageAny.sort(function(a, b) { return parseInt(b.size || 0, 10) - parseInt(a.size || 0, 10); });
    return pageAny[0].name;
  }
  return '';
}

/** Count distinct page-scan images (multi-page book signal for archive.org/embed viewer). */
function countInternetArchivePageLikeFiles(resultFiles) {
  if (!Array.isArray(resultFiles) || !resultFiles.length) return 0;
  var seen = {};
  var i, name, nm;
  for (i = 0; i < resultFiles.length; i++) {
    name = resultFiles[i].name || '';
    nm = name.toLowerCase();
    if (nm.indexOf('thumb') !== -1) continue;
    if (/^page\/.*\.(jpg|jpeg|png)$/i.test(name)) seen[name] = true;
  }
  return Object.keys(seen).length;
}

async function fetchInternetArchive(term, n) {
  // Internet Archive — historical illustrated books, prints, ephemera
  // Resolve real /page/*.jpg names via metadata (fixed path n1_w1200 is missing on many items).
  try {
    var iaDateMax = _bulkDesperateRelax ? 1970 : 1930;
    var q = '('+term+') AND mediatype:texts AND date:[* TO '+iaDateMax+']'
      +' AND -subject:(photograph) AND -subject:(photo)'
      +' AND -contributor:(Google) AND -contributor:(googlebooks)';
    var iaPage = Math.floor(Math.random()*6)+1; // pages 1-6
    var url = 'https://archive.org/advancedsearch.php?q='+encodeURIComponent(q)
      +'&fl[]=identifier,title,creator,date,description,contributor'
      +'&rows='+(n*6)+'&page='+iaPage+'&output=json';
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.response||!d.response.docs||!d.response.docs.length) return [];
    var items = d.response.docs.filter(function(o){
      if (!o.identifier) return false;
      if (/goog$/.test(o.identifier)) return false;
      var contrib = String(o.contributor||'').toLowerCase();
      if (contrib.indexOf('google') !== -1) return false;
      return true;
    });
    shuffle(items);
    var candidates = items.slice(0, Math.min(items.length, n * 6));
    var IA_META_MS = 8000;
    var metas = await Promise.all(candidates.map(function(o){
      return fetchWithTimeout('https://archive.org/metadata/'+encodeURIComponent(o.identifier)+'/files', IA_META_MS)
        .then(function(r){ return r.json(); }).catch(function(){ return null; });
    }));
    var results = [];
    var idSeen = {};
    var j, o, id, meta, rel, imgUrl;
    for (j = 0; j < candidates.length && results.length < n; j++) {
      o = candidates[j];
      id = o.identifier;
      if (!id || idSeen[id]) continue;
      meta = metas[j];
      rel = (meta && Array.isArray(meta.result)) ? pickInternetArchivePageImage(meta.result) : '';
      if (!rel) continue;
      idSeen[id] = true;
      imgUrl = 'https://archive.org/download/'+id+'/'+rel.split('/').map(encodeURIComponent).join('/');
      var pageCount = (meta && Array.isArray(meta.result)) ? countInternetArchivePageLikeFiles(meta.result) : 0;
      var row = {
        title: (Array.isArray(o.title) ? o.title[0] : o.title)||'Untitled',
        artist: (Array.isArray(o.creator) ? o.creator[0] : o.creator)||'Unknown',
        date: (Array.isArray(o.date) ? o.date[0] : o.date)||'',
        source: 'Internet Archive',
        description: (Array.isArray(o.description) ? o.description[0] : o.description||'').slice(0,200),
        downloadUrl: imgUrl,
        thumbnailUrl: imgUrl,
        sourceUrl: 'https://archive.org/details/'+id
      };
      if (pageCount >= 2) {
        row.embedUrl = 'https://archive.org/embed/' + encodeURIComponent(id);
      }
      results.push(row);
    }
    return results;
  } catch(e){ console.warn("fetchInternetArchive error:", e.message||e); return []; }
}

/** Larger derivative from Historypin thumb path (listing only returns /services/thumb/.../dim/320x300/...). */
function historypinPhotoUrls(imagePath) {
  if (!imagePath || String(imagePath).indexOf('/services/thumb/') !== 0) return null;
  var base = 'https://www.historypin.org';
  var p = String(imagePath);
  var fullPath = p
    .replace(/dim\/[^/]+/, 'dim/1600x1600')
    .replace(/quality\/\d+/, 'quality/88')
    .replace(/crop\/\d+/, 'crop/0');
  var thumbPath = p
    .replace(/dim\/[^/]+/, 'dim/800x800')
    .replace(/quality\/\d+/, 'quality/78');
  return { full: base + fullPath, thumb: base + thumbPath };
}

/** Exclude noisy Historypin pins from APIA / "Every Day" crowd projects (incl. "APIAHiP - Every Day"). */
function historypinIsApiaEveryDay(pin) {
  if (!pin) return false;
  function low(s) { return s ? String(s).toLowerCase() : ''; }
  function hasEveryDaySeries(s) {
    var t = low(s);
    return t.indexOf('apia every day') !== -1 || t.indexOf('apiahip') !== -1;
  }
  if (hasEveryDaySeries(pin.caption) || hasEveryDaySeries(pin.desc)
      || hasEveryDaySeries(pin.project) || hasEveryDaySeries(pin.title)) return true;
  if (pin.user && hasEveryDaySeries(pin.user.name)) return true;
  return false;
}

/**
 * Historypin — geotagged historical photos (read-only listing API; no key required).
 * https://historypin.github.io/api-docs/ — search uses comma-separated key:value pairs.
 */
async function fetchHistorypin(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var kw = String(term || '').trim().replace(/:/g, ' ').replace(/\s+/g, ' ').slice(0, 120);
    if (!kw.length) return [];
    var searchInner = 'special:photo,keyword:' + kw;
    var sorts = ['date_taken', '-recent', 'popular'];
    var sort = sorts[Math.floor(Math.random() * sorts.length)];
    var limit = Math.min(50, Math.max(12, n * 3));
    var page = Math.floor(Math.random() * 12) + 1;
    var url = 'https://www.historypin.org/en/api/pin/listing.json?search='
      + encodeURIComponent(searchInner) + '&limit=' + limit + '&page=' + page + '&sort=' + encodeURIComponent(sort);
    var d = await fetchWithTimeout(url, HTTP_MS, JSON_ACCEPT).then(function(r){ return r.json(); });
    if (!d || !d.results || !d.results.length) {
      url = 'https://www.historypin.org/en/api/pin/listing.json?search='
        + encodeURIComponent(searchInner) + '&limit=' + limit + '&page=1&sort=date_taken';
      d = await fetchWithTimeout(url, HTTP_MS, JSON_ACCEPT).then(function(r){ return r.json(); });
    }
    if (!d || !d.results || !d.results.length) return [];
    var items = d.results.filter(function(p){
      return p && p.type === 'photo' && p.image && p.id && !historypinIsApiaEveryDay(p);
    });
    shuffle(items);
    var results = [];
    for (var i = 0; i < items.length && results.length < n; i++) {
      var pin = items[i];
      var urls = historypinPhotoUrls(pin.image);
      if (!urls) continue;
      var cap = pin.caption || pin.desc || '';
      if (mosaicBatch && mosaicBatchMapTitle(cap)) continue;
      var uname = (pin.user && pin.user.name) ? pin.user.name : 'Unknown';
      results.push({
        title: cap.slice(0, 300) || 'Untitled',
        artist: uname,
        date: '',
        source: 'Historypin',
        description: (pin.project ? pin.project + ' · ' : '') + (pin.desc || '').slice(0, 200),
        downloadUrl: urls.full,
        thumbnailUrl: urls.thumb,
        sourceUrl: 'https://www.historypin.org/en/explore/pin/' + pin.id
      });
    }
    return results;
  } catch (e) { console.warn('fetchHistorypin error:', e.message || e); return []; }
}

var _nyplTokenWarned = false;
var _brooklynKeyWarned = false;

function nyplParseSearchCaptures(json) {
  var api = json && json.nyplAPI;
  if (!api || !api.response) return [];
  var resp = api.response;
  var hdr = resp.headers;
  // hdr.code is "200" on success — only bail on explicit error status, not on numeric codes.
  if (hdr && String(hdr.status || '').toLowerCase() === 'error') return [];
  var raw = resp.capture;
  if (raw == null) raw = resp.result;
  if (raw == null && resp.results) raw = resp.results;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function nyplCaptureTitle(cap) {
  var t = cap.title;
  if (typeof t === 'string') return t;
  if (Array.isArray(t) && t.length) return String(t[0]);
  return 'Untitled';
}

function nyplCaptureImageId(cap) {
  return cap.imageID || cap.imageId || cap.image_id || '';
}

function brooklynApiKey() {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env.OPENCOLLECTION_API_KEY || process.env.BROOKLYN_MUSEUM_API_KEY || '').trim();
}

function brooklynFirstImageRecord(obj) {
  if (!obj || !obj.images) return null;
  var imgs = obj.images;
  if (Array.isArray(imgs)) return imgs[0] || null;
  if (typeof imgs === 'object') return imgs['0'] || imgs[0] || null;
  return null;
}

function brooklynImageUrls(img) {
  if (!img || typeof img !== 'object') return { full: '', thumb: '' };
  var full = img.image_uri || img.zoom_uri || img.large_uri || img.web_uri || img.thumb_uri || '';
  var thumb = img.thumb_uri || img.image_uri || full;
  return { full: String(full).trim(), thumb: String(thumb).trim() };
}

function brooklynFlattenItems(items) {
  var out = [];
  if (!items || !items.length) return out;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it) continue;
    if (it.type === 'artist' && it.objects && it.objects.length) {
      for (var j = 0; j < it.objects.length; j++) {
        var o = it.objects[j];
        if (o) out.push({ object: o, artistFallback: it.name });
      }
    } else {
      out.push({ object: it, artistFallback: null });
    }
  }
  return out;
}

/**
 * Brooklyn Museum — OpenCollection JSON API (`collection.search`), same pattern as
 * [brooklynmuseum-api-examples](https://github.com/brooklynmuseum/brooklynmuseum-api-examples).
 *
 * **API keys:** The live site often serves the generic “Collection” marketing page for `/opencollection/api/*` URLs,
 * so a self-service key form may not appear (regardless of `?api_type=`). If no form exists, email
 * **bkmcollections@brooklynmuseum.org** (also linked from their collection pages under image/research services) and
 * ask for an OpenCollection API key for programmatic access. Set `OPENCOLLECTION_API_KEY` or `BROOKLYN_MUSEUM_API_KEY`
 * when you have a key.
 */
async function fetchBrooklyn(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var key = brooklynApiKey();
    if (!key) {
      if (!_brooklynKeyWarned) {
        _brooklynKeyWarned = true;
        console.warn('Brooklyn Museum OpenCollection: set OPENCOLLECTION_API_KEY or BROOKLYN_MUSEUM_API_KEY — the website often hides the old key form; request a key from bkmcollections@brooklynmuseum.org if needed.');
      }
      return [];
    }
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var q = String(term || '').trim();
    if (!q) return [];
    var limit = Math.min(50, Math.max(12, want * 4));
    var url = 'https://www.brooklynmuseum.org/opencollection/api/?method=collection.search&version=1&format=json'
      + '&api_key=' + encodeURIComponent(key)
      + '&results_limit=' + limit
      + '&keyword=' + encodeURIComponent(q)
      + '&name=' + encodeURIComponent(q);
    var r = await fetchWithTimeout(url, HTTP_MS, BROOKLYN_API_HEADERS);
    if (!r.ok) return [];
    var data = null;
    try {
      data = await r.json();
    } catch (e) {
      return [];
    }
    var items = data && data.response && data.response.resultset && data.response.resultset.items;
    if (!items || !items.length) return [];
    var flat = brooklynFlattenItems(items);
    shuffle(flat);
    var results = [];
    for (var i = 0; i < flat.length && results.length < want; i++) {
      var row = flat[i];
      var o = row.object;
      if (!o) continue;
      var imgRec = brooklynFirstImageRecord(o);
      var urls = brooklynImageUrls(imgRec);
      if (!urls.full && !urls.thumb) continue;
      var downloadUrl = urls.full || urls.thumb;
      var thumbnailUrl = urls.thumb || urls.full;
      var artist = row.artistFallback || '';
      if (!artist && o.artists && o.artists.length && o.artists[0]) {
        artist = o.artists[0].name || o.artists[0].display_name || '';
      }
      if (!artist) artist = 'Unknown';
      if (mosaicBatch && mosaicBatchMapTitle(o.title||'')) continue;
      var uri = o.uri || '';
      if (uri && uri.indexOf('http') !== 0) uri = 'https://www.brooklynmuseum.org' + uri;
      results.push({
        title: (o.title || 'Untitled').toString().slice(0, 300),
        artist: String(artist).slice(0, 200),
        date: (o.object_date || o.date || '').toString().slice(0, 80),
        source: 'Brooklyn Museum',
        description: (o.medium || '').toString().slice(0, 200),
        downloadUrl: downloadUrl,
        thumbnailUrl: thumbnailUrl,
        sourceUrl: uri || 'https://www.brooklynmuseum.org/opencollection/',
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchBrooklyn error:', e.message || e);
    return [];
  }
}

/**
 * NYPL Digital Collections (public-domain images only). Requires a free API token:
 * https://api.repo.nypl.org/sign_up — set env NYPL_REPO_API_TOKEN (Authorization: Token token=…).
 * Deprecation: API scheduled to end Aug 2026 per NYPL; no public replacement announced.
 */
async function fetchNypl(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var token = (typeof process !== 'undefined' && process.env && process.env.NYPL_REPO_API_TOKEN) || '';
    if (!token) {
      if (!_nyplTokenWarned) {
        _nyplTokenWarned = true;
        console.warn('NYPL Digital Collections: set NYPL_REPO_API_TOKEN to enable (https://api.repo.nypl.org/sign_up)');
      }
      return [];
    }
    var perPage = Math.min(100, Math.max(10, n * 3));
    var q = encodeURIComponent(String(term || '').trim());
    if (!q.length) return [];
    var auth = 'Token token=' + token;
    // Fetch page 1 first so we know totalPages, then optionally re-fetch a random page.
    var url = 'https://api.repo.nypl.org/api/v2/items/search?q=' + q
      + '&publicDomainOnly=true&per_page=' + perPage + '&page=1';
    var r = await fetchWithTimeout(url, HTTP_MS, Object.assign({}, JSON_ACCEPT, { Authorization: auth }));
    if (!r.ok) return [];
    var json = await r.json();
    var caps = nyplParseSearchCaptures(json);
    // If more pages exist, re-fetch a random page for variety.
    var nyplTotalPages = parseInt((json.nyplAPI && json.nyplAPI.request && json.nyplAPI.request.totalPages) || '1', 10) || 1;
    if (caps.length && nyplTotalPages > 1) {
      var randPage = Math.floor(Math.random() * Math.min(nyplTotalPages, 50)) + 1;
      if (randPage > 1) {
        var urlR = 'https://api.repo.nypl.org/api/v2/items/search?q=' + q
          + '&publicDomainOnly=true&per_page=' + perPage + '&page=' + randPage;
        var rR = await fetchWithTimeout(urlR, HTTP_MS, Object.assign({}, JSON_ACCEPT, { Authorization: auth }));
        if (rR.ok) {
          var jsonR = await rR.json();
          var capsR = nyplParseSearchCaptures(jsonR);
          if (capsR.length) caps = capsR;
        }
      }
    }
    if (!caps.length) return [];
    shuffle(caps);
    var results = [];
    for (var i = 0; i < caps.length && results.length < n; i++) {
      var cap = caps[i];
      var imageId = nyplCaptureImageId(cap);
      var downloadUrl = '';
      var thumbnailUrl = '';
      if (imageId) {
        thumbnailUrl = 'https://images.nypl.org/index.php?id=' + encodeURIComponent(imageId) + '&t=r';
        downloadUrl = 'https://images.nypl.org/index.php?id=' + encodeURIComponent(imageId) + '&t=v';
      } else if (cap.imageLinks && cap.imageLinks.imageLink) {
        var links = cap.imageLinks.imageLink;
        var arr = Array.isArray(links) ? links : [links];
        var pick = function(code) {
          for (var j = 0; j < arr.length; j++) {
            if (String(arr[j].$ || arr[j].type || '') === code) return arr[j].url || arr[j]._;
          }
          return '';
        };
        downloadUrl = pick('v') || pick('q') || pick('w') || '';
        thumbnailUrl = pick('r') || pick('w') || downloadUrl;
      }
      if (!downloadUrl) continue;
      if (mosaicBatch && mosaicBatchMapTitle(nyplCaptureTitle(cap))) continue;
      var itemLink = cap.itemLink || cap.item_link || '';
      if (itemLink && itemLink.indexOf('http') !== 0) itemLink = 'https://digitalcollections.nypl.org' + itemLink;
      results.push({
        title: nyplCaptureTitle(cap),
        artist: 'New York Public Library',
        date: '',
        source: 'NYPL Digital Collections',
        description: (cap.typeOfResource || '').toString().slice(0, 200),
        downloadUrl: downloadUrl,
        thumbnailUrl: thumbnailUrl || downloadUrl,
        sourceUrl: itemLink || 'https://digitalcollections.nypl.org/'
      });
    }
    return results;
  } catch (e) { console.warn('fetchNypl error:', e.message || e); return []; }
}

/**
 * Vatican Museums — [Online Catalogue](https://catalogo.museivaticani.va/) (CollectiveAccess).
 * No public JSON API; we parse HTML from the keyword search results page.
 * Images are served over HTTP; use same-origin /proxy for the UI.
 */
async function fetchVatican(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  var VATICAN_ORIGIN = 'https://catalogo.museivaticani.va';
  try {
    var q = String(term || '').trim();
    if (!q) return [];
    var searchUrl = VATICAN_ORIGIN + '/index.php/Search/objects?search=' + encodeURIComponent(q);
    var html = await fetchWithTimeout(searchUrl, HTTP_MS, {
      'User-Agent': 'Mozilla/5.0 (compatible; Iconothica/1.0)',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en,it',
    }).then(function (r) {
      return r.text();
    });
    if (!html || html.indexOf('bResultItemContent') === -1) return [];
    var rx = /<a href='(\/index\.php\/Detail\/objects\/[^']+)'><img src='([^']+)'[^>]*><\/a><\/div>\s*<div class='bResultItemText'>\s*<small><a[^>]*>[^<]*<\/a><\/small><br\/><a[^>]*>([^<]+)<\/a>/g;
    var acc = [];
    var m;
    while ((m = rx.exec(html)) !== null) {
      var detailPath = m[1];
      var imgRaw = m[2];
      var title = (m[3] || '').replace(/\s+/g, ' ').trim();
      if (!imgRaw || !title) continue;
      if (mosaicBatch && mosaicBatchMapTitle(title)) continue;
      var absImg = /^https?:\/\//i.test(imgRaw) ? imgRaw : VATICAN_ORIGIN + imgRaw;
      var proxied = proxyImageUrl(absImg);
      acc.push({
        title: title,
        artist: 'Vatican Museums',
        date: '',
        source: 'Vatican Museums',
        description: 'Online Catalogue',
        downloadUrl: proxied,
        thumbnailUrl: proxied,
        sourceUrl: VATICAN_ORIGIN + detailPath,
      });
    }
    shuffle(acc);
    return acc.slice(0, n);
  } catch (e) {
    console.warn('fetchVatican error:', e.message || e);
    return [];
  }
}

var digitalBodleianClient = require('./sources/digital-bodleian/client');

/**
 * Princeton University Art Museum — [Collections API](https://github.com/Princeton-University-Art-Museum/puam-api-docs) (no key).
 * Search returns IIIF Image API bases under `primaryimage`; images served from media.artmuseum.princeton.edu.
 */
var PRINCETON_API = 'https://data.artmuseum.princeton.edu';

async function fetchPrinceton(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var q = String(term || '').replace(/[\x00-\x1f]+/g, ' ').trim();
    if (!q) return [];
    var size = Math.min(100, Math.max(want * 3, 16));
    var from = Math.floor(Math.random() * 12) * size;
    var url = PRINCETON_API + '/search?q=' + encodeURIComponent(q)
      + '&type=artobjects&size=' + size + '&from=' + from;
    var r = await fetchWithTimeout(url, HTTP_MS, JSON_ACCEPT);
    if (!r.ok) return [];
    var data = await r.json();
    var hits = data && data.hits && data.hits.hits;
    if (!hits || !hits.length) {
      r = await fetchWithTimeout(
        PRINCETON_API + '/search?q=' + encodeURIComponent(q) + '&type=artobjects&size=' + size + '&from=0',
        HTTP_MS,
        JSON_ACCEPT
      );
      if (!r.ok) return [];
      data = await r.json();
      hits = data && data.hits && data.hits.hits;
    }
    if (!hits || !hits.length) return [];
    shuffle(hits);
    var results = [];
    for (var i = 0; i < hits.length && results.length < want; i++) {
      var src = hits[i]._source || {};
      var pid = src.objectid;
      var imgArr = src.primaryimage;
      var base = Array.isArray(imgArr) && imgArr.length ? String(imgArr[0]).trim() : '';
      if (!pid || !base || base.indexOf('http') !== 0) continue;
      if (base.indexOf('iiif') === -1) continue;
      if (mosaicBatch && mosaicBatchMapTitle(src.displaytitle||'')) continue;
      var downloadUrl = base.replace(/\/*$/, '') + '/full/max/0/default.jpg';
      var thumbnailUrl = base.replace(/\/*$/, '') + '/full/!800,800/0/default.jpg';
      results.push({
        title: (src.displaytitle || 'Untitled').toString().slice(0, 300),
        artist: (src.displaymaker || 'Unknown').toString().slice(0, 200),
        date: (src.displaydate || '').toString().slice(0, 80),
        source: 'Princeton University Art Museum',
        description: (src.medium || '').toString().slice(0, 200),
        downloadUrl: downloadUrl,
        thumbnailUrl: thumbnailUrl,
        sourceUrl: 'https://artmuseum.princeton.edu/art/collections/objects/' + pid,
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchPrinceton error:', e.message || e);
    return [];
  }
}

/**
 * Fitzwilliam Museum (Cambridge) — REST API https://data.fitzmuseum.cam.ac.uk/api/v1/docs
 * Requires a bearer token (create an account; API is authenticated). Set FITZWILLIAM_API_TOKEN.
 * Images are CC-BY-NC-SA; structured metadata CC0.
 */
var FITZWILLIAM_API_BASE = 'https://data.fitzmuseum.cam.ac.uk/api/v1';

function getFitzwilliamToken() {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env.FITZWILLIAM_API_TOKEN || process.env.FITZWILLIAM_BEARER_TOKEN || '').trim();
}

var _fitzAuthRejected = false;

function fitzFlattenRecords(body) {
  if (!body || body.data == null) return [];
  var d = body.data;
  if (Array.isArray(d)) return d;
  return [d];
}

/** Walk nested API JSON for first usable image or IIIF base URL. */
function fitzFirstImageUrl(node, depth) {
  if (depth > 10 || node == null) return '';
  if (typeof node === 'string') {
    var s = node.trim();
    if (!/^https?:\/\//i.test(s)) return '';
    if (/\.(jpe?g|png|gif|webp)(\?|$)/i.test(s)) return s;
    if (/\/iiif\//i.test(s) || /imagestore\//i.test(s)) return s;
    return '';
  }
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      var u = fitzFirstImageUrl(node[i], depth + 1);
      if (u) return u;
    }
    return '';
  }
  if (typeof node === 'object') {
    var pref = ['iiif', 'iiifUrl', 'zoom', 'processed', 'large', 'original', 'imageUrl', 'url', 'publicUrl', 'jpeg', 'tiff'];
    for (var pi = 0; pi < pref.length; pi++) {
      if (node[pref[pi]] != null) {
        var u2 = fitzFirstImageUrl(node[pref[pi]], depth + 1);
        if (u2) return u2;
      }
    }
    for (var k in node) {
      var u3 = fitzFirstImageUrl(node[k], depth + 1);
      if (u3) return u3;
    }
  }
  return '';
}

function fitzIiifMaxJpeg(base) {
  var b = String(base || '').replace(/\/*$/, '');
  if (!b || b.indexOf('http') !== 0) return '';
  if (b.indexOf('/iiif/') === -1) return b;
  return b + '/full/max/0/default.jpg';
}

function fitzRecordPageUrl(item) {
  var id = (item && (item.id != null ? String(item.id) : '')) || '';
  var m = id.match(/object-(\d+)/i);
  if (m) return 'https://data.fitzmuseum.cam.ac.uk/id/object/' + m[1];
  var admin = item && item.attributes && item.attributes.admin;
  if (admin && admin.id != null) return 'https://data.fitzmuseum.cam.ac.uk/id/object/' + String(admin.id);
  return '';
}

async function fetchFitzwilliam(term, n) {
  try {
    var token = getFitzwilliamToken();
    if (!token || _fitzAuthRejected) return [];
    var want = Math.max(1, Math.min(48, parseInt(n, 10) || 12));
    var q = String(term || '').replace(/[\x00-\x1f]+/g, ' ').trim();
    if (!q) return [];

    var page = 1 + Math.floor(Math.random() * 10);
    var size = Math.min(100, Math.max(want * 4, 20));
    var url = FITZWILLIAM_API_BASE + '/objects?query=' + encodeURIComponent(q)
      + '&hasImage=1&size=' + size + '&page=' + page;
    var authH = Object.assign({}, JSON_ACCEPT, {
      Authorization: 'Bearer ' + token,
    });
    var r = await hostRateLimit('data.fitzmuseum.cam.ac.uk', function() {
      return fetchWithTimeout(url, HTTP_MS, authH);
    });
    if (!r.ok) {
      if (r.status === 401) {
        console.warn('fetchFitzwilliam: token rejected (401) — check FITZWILLIAM_API_TOKEN');
        _fitzAuthRejected = true;
      }
      return [];
    }
    var body = null;
    try { body = await r.json(); } catch (e) { return []; }
    var rows = fitzFlattenRecords(body);
    if (!rows.length && page > 1) {
      r = await hostRateLimit('data.fitzmuseum.cam.ac.uk', function() {
        return fetchWithTimeout(
          FITZWILLIAM_API_BASE + '/objects?query=' + encodeURIComponent(q) + '&hasImage=1&size=' + size + '&page=1',
          HTTP_MS,
          authH
        );
      });
      if (!r.ok) return [];
      try { body = await r.json(); } catch (e) { return []; }
      rows = fitzFlattenRecords(body);
    }
    if (!rows.length) return [];
    shuffle(rows);
    var out = [];
    for (var i = 0; i < rows.length && out.length < want; i++) {
      var item = rows[i];
      var attrs = item.attributes || item;
      var title = (attrs.summary_title || attrs.title || attrs.name || 'Untitled').toString().slice(0, 300);
      var imgRaw = fitzFirstImageUrl(attrs.multimedia, 0) || fitzFirstImageUrl(attrs, 0);
      if (!imgRaw) continue;
      var downloadUrl = fitzIiifMaxJpeg(imgRaw);
      if (!downloadUrl) continue;
      var thumb = downloadUrl.indexOf('/iiif/') !== -1
        ? downloadUrl.replace(/\/full\/max\/0\/default\.jpe?g$/i, '/full/!800,800/0/default.jpg')
        : downloadUrl;
      var lifecycle = attrs.lifecycle || {};
      var artist = '';
      if (lifecycle.creation && lifecycle.creation[0] && lifecycle.creation[0].maker) {
        var mk = lifecycle.creation[0].maker;
        artist = (Array.isArray(mk) ? mk[0] : mk) || '';
        if (typeof artist === 'object') artist = artist.name || artist.summary_title || '';
      }
      out.push({
        title: title,
        artist: String(artist || 'Unknown').slice(0, 200),
        date: (attrs.production_date || attrs.date || '').toString().slice(0, 80),
        source: 'Fitzwilliam Museum',
        description: (attrs.description || attrs.summary || '').toString().slice(0, 400),
        medium: (attrs.materials || attrs.techniques || '').toString().slice(0, 200),
        downloadUrl: downloadUrl,
        thumbnailUrl: thumb,
        sourceUrl: fitzRecordPageUrl(item) || 'https://data.fitzmuseum.cam.ac.uk/',
      });
    }
    return out;
  } catch (e) {
    console.warn('fetchFitzwilliam error:', e.message || e);
    return [];
  }
}

/*
 * Institutions with strong open-access IIIF/JPEGs but no dedicated fetcher here yet (manual / future):
 * Clark Art Institute, Frick Photoarchive, Ashmolean, Nasjonalmuseet (Norway), Belvedere Vienna,
 * Birmingham Museums, St. Louis Art Museum — use object-page downloads or IIIF manifests.
 */

/**
 * Yale Library Digital Collections — [LibrarySearch](https://collections.library.yale.edu/catalog/).
 * Blacklight `catalog.json` search + HTML record pages (IIIF image service IDs are embedded in HTML).
 */
var YALE_CATALOG_ORIGIN = 'https://collections.library.yale.edu';
var YALE_CATALOG_JSON = YALE_CATALOG_ORIGIN + '/catalog.json';
var YALE_PAGE_HEADERS = Object.assign({}, JSON_ACCEPT, {
  Referer: YALE_CATALOG_ORIGIN + '/',
  Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
});

function yaleStripHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function yaleAttrValue(attr) {
  if (attr == null) return '';
  if (typeof attr === 'string') return yaleStripHtml(attr);
  if (attr.attributes && attr.attributes.value != null) return yaleStripHtml(String(attr.attributes.value));
  return '';
}

function yaleHitTitle(hit) {
  if (!hit || !hit.attributes) return 'Untitled';
  var t = hit.attributes.title;
  if (typeof t === 'string' && t.trim()) return t.trim().slice(0, 300);
  return 'Untitled';
}

function yaleHitCreator(hit) {
  if (!hit || !hit.attributes) return 'Unknown';
  var keys = ['creator_ssim', 'creator_tesim', 'contributor_tsim', 'sourceCreator_tesim'];
  for (var i = 0; i < keys.length; i++) {
    var v = yaleAttrValue(hit.attributes[keys[i]]);
    if (v) return v.slice(0, 200);
  }
  return 'Unknown';
}

function yaleHitDate(hit) {
  if (!hit || !hit.attributes) return '';
  var v = yaleAttrValue(hit.attributes.date_ssim);
  return v ? v.slice(0, 80) : '';
}

function yaleExtractIiifId(html) {
  var m = String(html).match(/collections\.library\.yale\.edu\/iiif\/2\/(\d+)\//i);
  return m ? m[1] : '';
}

async function fetchYaleSearchHits(term, limit) {
  var q = String(term || '').replace(/[\x00-\x1f]+/g, ' ').trim();
  if (!q) return [];
  var perPage = Math.min(50, Math.max(12, limit));
  var page = Math.floor(Math.random() * 35) + 1;
  var url = YALE_CATALOG_JSON + '?q=' + encodeURIComponent(q)
    + '&per_page=' + perPage + '&page=' + page
    + '&f%5Bformat%5D%5B%5D=' + encodeURIComponent('still image')
    + '&f%5Bvisibility_ssi%5D%5B%5D=' + encodeURIComponent('Public');
  var r = await fetchWithTimeout(url, HTTP_MS, JSON_ACCEPT);
  if (!r.ok) return [];
  var json = null;
  try {
    json = await r.json();
  } catch (e) {
    return [];
  }
  var data = json && json.data;
  if (!data || !data.length) {
    r = await fetchWithTimeout(
      YALE_CATALOG_JSON + '?q=' + encodeURIComponent(q)
        + '&per_page=' + perPage + '&page=1'
        + '&f%5Bformat%5D%5B%5D=' + encodeURIComponent('still image')
        + '&f%5Bvisibility_ssi%5D%5B%5D=' + encodeURIComponent('Public'),
      HTTP_MS,
      JSON_ACCEPT
    );
    if (!r.ok) return [];
    try {
      json = await r.json();
    } catch (e) {
      return [];
    }
    data = json && json.data;
  }
  return Array.isArray(data) ? data : [];
}

async function fetchYaleIiifIdForCatalogId(id) {
  var url = YALE_CATALOG_ORIGIN + '/catalog/' + encodeURIComponent(String(id));
  var r = await fetchWithTimeout(url, HTTP_MS, YALE_PAGE_HEADERS);
  if (!r.ok) return '';
  var html = '';
  try {
    html = await r.text();
  } catch (e) {
    return '';
  }
  return yaleExtractIiifId(html);
}

async function fetchYale(term, n) {
  try {
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var hits = await fetchYaleSearchHits(term, want * 3);
    if (!hits.length) return [];
    shuffle(hits);
    var results = [];
    for (var i = 0; i < hits.length && results.length < want; i++) {
      var hit = hits[i];
      var cid = hit.id;
      if (!cid) continue;
      var iiifId = await fetchYaleIiifIdForCatalogId(cid);
      if (!iiifId) continue;
      var base = YALE_CATALOG_ORIGIN + '/iiif/2/' + iiifId + '/full';
      results.push({
        title: yaleHitTitle(hit),
        artist: yaleHitCreator(hit),
        date: yaleHitDate(hit),
        source: 'Yale Library Digital Collections',
        description: (yaleAttrValue(hit.attributes && hit.attributes.resourceType_tesim) || 'still image').slice(0, 200),
        downloadUrl: base + '/full/0/default.jpg',
        thumbnailUrl: base + '/!600,600/0/default.jpg',
        sourceUrl: YALE_CATALOG_ORIGIN + '/catalog/' + encodeURIComponent(String(cid)),
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchYale error:', e.message || e);
    return [];
  }
}

/** Getty Museum Collection — [SPARQL](https://data.getty.edu/museum/collection/sparql) + object JSON + IIIF ([docs](https://data.getty.edu/museum/collection/docs/)). */
var GETTY_SPARQL = 'https://data.getty.edu/museum/collection/sparql';
var GETTY_OBJECT_PAGE = 'https://www.getty.edu/art/collection/object/';

function gettyNormalizeSearchWords(term) {
  var s = String(term || '')
    .replace(/[\x00-\x1f]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!s) return [];
  return s.split(/\s+/).filter(Boolean).slice(0, 6);
}

/**
 * Words that must NOT be used as the sole term in a Getty SPARQL single-word fallback.
 * These are generic English words, ambiguous surnames/place-names, or short tokens that
 * return large irrelevant result sets (e.g. "cook" → 800+ photographs of cooks/people
 * named Cook; "kimberley" → South African diamond-mine photos instead of Aboriginal art).
 */
var GETTY_FALLBACK_SKIP_WORDS = new Set([
  // Common English verbs / nouns that double as surnames or place-names
  'cook','cooke','cooks','cooking','cook',
  // Generic geographic/cultural words (produce unrelated hits)
  'island','islands','isle','isles','bay','cape','point','coast','coastal',
  'north','south','east','west','upper','lower','central','inner','outer',
  'great','little','old','new','middle','western','eastern','southern','northern',
  // Materials / object types (too broad without qualifying words)
  'art','arts','artifact','artifacts','object','objects','piece','item',
  'figure','figures','carving','carvings','mask','masks','drum','drums',
  'shield','shields','canoe','canoes','club','clubs','paddle','paddles',
  'rock','stone','wood','bark','bone','shell','bead','cloth','cord','rope',
  'mine','mines','mining','miner','miners',
  // People / demography words
  'man','men','woman','women','people','person','tribe','tribal','indigenous',
  'native','national','chief','warrior','priest','artist','maker',
  // Colour / adjective words
  'black','white','brown','red','blue','green','golden','silver',
  // Generic place/building words
  'house','home','village','town','city','county','state','country','region',
  'station','market','yard','garden','camp','field','road','street',
  // Common proper-noun first-names that cause surname/place false-positives
  'james','john','william','george','henry','charles','edward','robert','thomas',
  // Ambiguous geographic names that refer to unrelated places in the Getty corpus
  'kimberley',   // Australian rock-art region AND South African diamond-mine (both in Getty)
  'marshall',    // Marshall Islands AND George/Thurgood Marshall etc.
  'caroline',    // Caroline Islands AND personal name
  'coral',       // Coral Sea AND personal name / decorative motif
]);

function gettySparqlEscapeWord(w) {
  return String(w).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function gettyUuidFromObjectUri(uri) {
  var m = String(uri || '').match(/\/object\/([a-f0-9-]{36})\b/i);
  return m ? m[1] : '';
}

function gettyExtractIiifJpeg(obj) {
  var best = '';
  function walk(o, depth) {
    if (!o || depth > 14) return;
    if (typeof o === 'string') {
      var u = o;
      if (u.indexOf('media.getty.edu/iiif/image/') !== -1 && u.indexOf('/full/') !== -1 && /\.jpe?g$/i.test(u)) {
        best = u;
      }
      return;
    }
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) walk(o[i], depth + 1);
      return;
    }
    if (typeof o === 'object') {
      var keys = Object.keys(o);
      for (var k = 0; k < keys.length; k++) walk(o[keys[k]], depth + 1);
    }
  }
  walk(obj, 0);
  return best;
}

function gettyIiifThumb(fullJpegUrl) {
  if (!fullJpegUrl || typeof fullJpegUrl !== 'string') return '';
  return fullJpegUrl.replace(/\/full\/[^/]+\/[^/]+\/default\.jpe?g$/i, '/full/!600,/0/default.jpg');
}
function gettyIiifMax(fullJpegUrl) {
  if (!fullJpegUrl || typeof fullJpegUrl !== 'string') return fullJpegUrl;
  return fullJpegUrl.replace(/\/full\/[^/]+\/[^/]+\/default\.jpe?g$/i, '/full/max/0/default.jpg');
}

function gettyExtractArtist(j) {
  var pb = j.produced_by;
  if (!pb || typeof pb !== 'object') return 'Unknown';
  var refs = pb.referred_to_by;
  if (!Array.isArray(refs)) return 'Unknown';
  for (var i = 0; i < refs.length; i++) {
    var r = refs[i];
    if (r && r._label && String(r._label).indexOf('Producer Name') !== -1 && r.content) {
      return String(r.content).replace(/\s+/g, ' ').trim();
    }
  }
  return 'Unknown';
}

function gettyExtractDate(j) {
  var pb = j.produced_by;
  if (!pb || typeof pb !== 'object') return '';
  var ts = pb.timespan;
  if (ts && ts.begin_of_the_begin) return String(ts.begin_of_the_begin).slice(0, 4);
  if (ts && ts._label) return String(ts._label).trim();
  return '';
}

/**
 * Optional British Museum sub-corpus: objects in the Getty catalog whose acquisition label or title
 * references the British Museum (same general scope as the website group, via SPARQL-available fields).
 * @see https://www.getty.edu/art/collection/group/104QQ2
 */
function gettySparqlBritishMuseumRestrictionBlock() {
  return ''
    + '  {\n'
    + '    ?obj crm:P24i_changed_ownership_through ?acq .\n'
    + '    ?acq <http://www.w3.org/2000/01/rdf-schema#label> ?acqLabel .\n'
    + '    FILTER(CONTAINS(LCASE(?acqLabel), "british museum"))\n'
    + '  } UNION {\n'
    + '    FILTER(CONTAINS(LCASE(?label), "british museum"))\n'
    + '  }\n';
}

async function fetchGettySparqlObjectUris(term, limit, opts) {
  var britishMuseum = opts && opts.britishMuseum;
  var words = gettyNormalizeSearchWords(term);
  if (!words.length) return [];
  var filters = words.map(function(w) {
    return 'FILTER(CONTAINS(LCASE(?label), "' + gettySparqlEscapeWord(w) + '"))';
  }).join('\n  ');
  var bmBlock = britishMuseum ? gettySparqlBritishMuseumRestrictionBlock() : '';
  var q = ''
    + 'PREFIX crm: <http://www.cidoc-crm.org/cidoc-crm/>\n'
    + 'SELECT DISTINCT ?obj ?label WHERE {\n'
    + '  ?obj a crm:E22_Human-Made_Object .\n'
    + '  ?obj <http://www.w3.org/2000/01/rdf-schema#label> ?label .\n'
    + '  ?obj crm:P138i_has_representation ?vis .\n'
    + bmBlock
    + '  ' + filters + '\n'
    + '} LIMIT ' + Math.max(1, Math.min(120, limit)) + '\n';
  var init = { method: 'POST', headers: {
    Accept: 'application/sparql-results+json',
    'Content-Type': 'application/sparql-query',
    'User-Agent': HTTP_BROWSER_UA,
  }, body: q, signal: _combinedFetchSignal(HTTP_MS, _searchAbortSignal) };
  var t0 = Date.now();
  var r = await hostRateLimit('data.getty.edu', function() {
    return fetch(GETTY_SPARQL, init).then(function(resp) {
      if (_apiDebugSink) {
        try {
          _apiDebugSink({ host: 'data.getty.edu', status: resp.status, ok: resp.ok, ms: Date.now() - t0 });
        } catch (e) {}
      }
      return resp;
    });
  });
  if (!r.ok) return [];
  var data = null;
  try {
    data = await r.json();
  } catch (e) {
    return [];
  }
  var bindings = data && data.results && data.results.bindings;
  if (!bindings || !bindings.length) return [];
  var out = [];
  var seen = Object.create(null);
  for (var i = 0; i < bindings.length; i++) {
    var b = bindings[i].obj;
    if (!b || b.type !== 'uri' || !b.value) continue;
    if (seen[b.value]) continue;
    seen[b.value] = true;
    out.push(b.value);
  }
  return out;
}

async function fetchGetty(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var q = String(term || '').trim();
    if (!q) return [];
    var uris = await fetchGettySparqlObjectUris(q, want * 6, null);
    if (!uris.length) {
      // Single-word fallback: walk the normalised words in order and try the first one
      // that is both long enough and not in the ambiguous/generic skip list.
      // "cook islands" → skip 'cook' (too generic) + 'islands' (too generic) → give up.
      // "kimberley rock art" → skip 'kimberley' (ambiguous: AU region vs SA mine) → skip
      //   'rock', 'art' (generic) → give up — better to return nothing than mine photos.
      var ws = gettyNormalizeSearchWords(q);
      for (var _fi = 0; _fi < ws.length && !uris.length; _fi++) {
        var _fw = ws[_fi];
        if (_fw.length < 6 || GETTY_FALLBACK_SKIP_WORDS.has(_fw)) continue;
        uris = await fetchGettySparqlObjectUris(_fw, want * 6, null);
      }
    }
    shuffle(uris);
    var results = [];
    for (var u = 0; u < uris.length && results.length < want; u++) {
      var uri = uris[u];
      var objUrl = uri.indexOf('http') === 0 ? uri : ('https://data.getty.edu' + uri);
      var jr = await fetchWithTimeout(objUrl, HTTP_MS, Object.assign({ Accept: 'application/json' }, JSON_ACCEPT));
      if (!jr.ok) continue;
      var j = null;
      try {
        j = await jr.json();
      } catch (e) {
        continue;
      }
      if (!j || j.type !== 'HumanMadeObject') continue;
      var img = gettyExtractIiifJpeg(j);
      if (!img) continue;
      var uuid = gettyUuidFromObjectUri(j.id || objUrl);
      var title = (j._label && String(j._label).replace(/\s*\([^)]*\)\s*$/, '').trim()) || 'Untitled';
      if (title.length > 200) title = title.slice(0, 200) + '…';
      if (mosaicBatch && mosaicBatchMapTitle(title)) continue;
      results.push({
        title: title,
        artist: gettyExtractArtist(j),
        date: gettyExtractDate(j),
        source: 'J. Paul Getty Museum',
        description: (Array.isArray(j.classified_as) && j.classified_as[1] && j.classified_as[1]._label)
          ? String(j.classified_as[1]._label)
          : '',
        downloadUrl: gettyIiifMax(img) || img,
        thumbnailUrl: gettyIiifThumb(img) || img,
        sourceUrl: uuid ? (GETTY_OBJECT_PAGE + uuid) : (j.id || objUrl),
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchGetty error:', e.message || e);
    return [];
  }
}

/**
 * British Museum–related works in the J. Paul Getty Museum collection (same API as fetchGetty).
 * SPARQL restricts to objects whose acquisition provenance or title references the British Museum.
 * @see https://www.getty.edu/art/collection/group/104QQ2
 */
async function fetchBritishMuseumGetty(term, n, opts) {
  opts = opts || {};
  var mosaicBatch = !!opts.mosaicBatch;
  try {
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var q = String(term || '').trim();
    if (!q) return [];
    var bmOpt = { britishMuseum: true };
    var uris = await fetchGettySparqlObjectUris(q, want * 6, bmOpt);
    if (!uris.length) {
      var ws2 = gettyNormalizeSearchWords(q);
      for (var _fi2 = 0; _fi2 < ws2.length && !uris.length; _fi2++) {
        var _fw2 = ws2[_fi2];
        if (_fw2.length < 6 || GETTY_FALLBACK_SKIP_WORDS.has(_fw2)) continue;
        uris = await fetchGettySparqlObjectUris(_fw2, want * 6, bmOpt);
      }
    }
    shuffle(uris);
    var results = [];
    for (var u = 0; u < uris.length && results.length < want; u++) {
      var uri = uris[u];
      var objUrl = uri.indexOf('http') === 0 ? uri : ('https://data.getty.edu' + uri);
      var jr = await fetchWithTimeout(objUrl, HTTP_MS, Object.assign({ Accept: 'application/json' }, JSON_ACCEPT));
      if (!jr.ok) continue;
      var j = null;
      try {
        j = await jr.json();
      } catch (e) {
        continue;
      }
      if (!j || j.type !== 'HumanMadeObject') continue;
      var img = gettyExtractIiifJpeg(j);
      if (!img) continue;
      var uuid = gettyUuidFromObjectUri(j.id || objUrl);
      var title = (j._label && String(j._label).replace(/\s*\([^)]*\)\s*$/, '').trim()) || 'Untitled';
      if (title.length > 200) title = title.slice(0, 200) + '…';
      if (mosaicBatch && mosaicBatchMapTitle(title)) continue;
      results.push({
        title: title,
        artist: gettyExtractArtist(j),
        date: gettyExtractDate(j),
        source: 'British Museum (via Getty)',
        description: (Array.isArray(j.classified_as) && j.classified_as[1] && j.classified_as[1]._label)
          ? String(j.classified_as[1]._label)
          : '',
        downloadUrl: gettyIiifMax(img) || img,
        thumbnailUrl: gettyIiifThumb(img) || img,
        sourceUrl: uuid ? (GETTY_OBJECT_PAGE + uuid) : (j.id || objUrl),
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchBritishMuseumGetty error:', e.message || e);
    return [];
  }
}

/**
 * Bodleian Libraries — [Digital Bodleian](https://digital.bodleian.ox.ac.uk/) JSON-LD search + IIIF.
 */
async function fetchBodleian(term, n) {
  try {
    var q = String(term || '').trim();
    if (!q) return [];
    var page = await digitalBodleianClient.fetchSearchPage(fetchWithTimeout, HTTP_MS, { q: q, page: 1 });
    var members = page.members || [];
    var acc = [];
    for (var i = 0; i < members.length; i++) {
      var norm = digitalBodleianClient.normalizeSearchHit(members[i]);
      if (!norm.thumbnailUrl || !norm.htmlUrl) continue;
      acc.push({
        title: norm.label,
        artist: 'Bodleian Libraries',
        date: norm.date,
        source: 'Digital Bodleian',
        description: norm.description,
        downloadUrl: norm.thumbnailUrl.replace(/\/full\/[^/]+\//, '/full/max/') || norm.thumbnailUrl,
        thumbnailUrl: norm.thumbnailUrl,
        sourceUrl: norm.htmlUrl,
      });
    }
    shuffle(acc);
    return acc.slice(0, n);
  } catch (e) {
    console.warn('fetchBodleian error:', e.message || e);
    return [];
  }
}

// ── National Gallery, London (UK) — Elasticsearch + IIIF ────────────────────
// Docs: https://www.nationalgallery.org.uk/documentation/ngacuk/collection-data
var NG_ES_SEARCH = 'https://data.ng.ac.uk/es/public/_search';
var NG_IIIF_BASE = 'https://media.ng-london.org.uk/iiif';

function ngNormalizeQuery(term) {
  return String(term || '').replace(/[\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function ngExtractTitle(src) {
  var tl = src && src.title;
  if (!tl || !tl.length) return 'Untitled';
  for (var i = 0; i < tl.length; i++) {
    if (tl[i] && tl[i].type === 'full title' && tl[i].value) return String(tl[i].value);
  }
  if (tl[0] && tl[0].value) return String(tl[0].value);
  return 'Untitled';
}

function ngExtractArtist(src) {
  try {
    var c0 = src.creation && src.creation[0];
    var mk = c0 && c0.maker && c0.maker[0];
    if (mk && mk.summary && mk.summary.title) return String(mk.summary.title);
  } catch (e) {}
  return '';
}

function ngExtractDate(src) {
  try {
    var c0 = src.creation && src.creation[0];
    var d0 = c0 && c0.date && c0.date[0];
    if (d0 && d0.value) return String(d0.value);
  } catch (e) {}
  return '';
}

function ngExtractDescription(src) {
  var d = src && src.description;
  if (!d) return '';
  if (typeof d.__short_text === 'string') return d.__short_text.replace(/\s+/g, ' ').trim().slice(0, 500);
  return '';
}

/**
 * PID (NG alternative) from CIIM identifier — this is the manifest key for IIIF on media.ng-london.org.uk.
 * Do NOT use multimedia @admin.uid for /iiif/{pid}/full/… — the server returns the same 512×384 placeholder JPEG
 * for unrelated PIDs; the real image id lives inside the object manifest (canvas image service @id).
 */
function ngPidNgAlternative(src) {
  var idents = src && src.identifier;
  if (!Array.isArray(idents)) return '';
  for (var i = 0; i < idents.length; i++) {
    var it = idents[i];
    if (it && String(it.type || '').indexOf('PID (NG alternative)') !== -1 && it.value) {
      return String(it.value).trim();
    }
  }
  return '';
}

function ngObjectPageUrl(src) {
  var uid = src && src['@admin'] && src['@admin'].uid;
  if (!uid) return 'https://data.ng.ac.uk/';
  return 'https://data.ng.ac.uk/' + encodeURIComponent(uid);
}

/** IIIF Image API 2 service @id from `resource.service` (object or array). */
function ngServiceIdFromImage2Service(svc) {
  if (!svc) return '';
  if (typeof svc === 'object' && !Array.isArray(svc)) {
    var one = svc['@id'] || svc.id;
    return typeof one === 'string' ? one.replace(/\/$/, '') : '';
  }
  if (Array.isArray(svc)) {
    for (var si = 0; si < svc.length; si++) {
      var s = svc[si];
      if (!s || typeof s !== 'object') continue;
      var id = s['@id'] || s.id;
      if (typeof id === 'string' && /^https?:\/\//i.test(id)) return id.replace(/\/$/, '');
    }
  }
  return '';
}

/**
 * Image API base URL from painting resource: prefer `service.@id`, else parse …/iiif/{id}/… from `resource.@id`
 * (e.g. full JPEG URL) so we never thumbnail using the object-level PID path alone.
 */
function ngServiceBaseFromResource(res) {
  if (!res || typeof res !== 'object') return '';
  var sid = ngServiceIdFromImage2Service(res.service);
  if (sid) return sid;
  var rid = res['@id'] || res.id;
  if (typeof rid === 'string' && /\/iiif\/[^/]+\//i.test(rid)) {
    var m = rid.match(/^(https?:\/\/[^/]+\/iiif\/[^/]+)/i);
    if (m) return m[1].replace(/\/$/, '');
  }
  return '';
}

function ngParsePresentation3FirstImageServiceBase(doc) {
  if (!doc || !doc.items || !doc.items.length) return '';
  var canvas = doc.items[0];
  var ap = canvas && canvas.items && canvas.items[0];
  var ann = ap && ap.items && ap.items[0];
  if (!ann) return '';
  var body = ann.body;
  if (Array.isArray(body)) body = body[0];
  if (!body || typeof body !== 'object') return '';
  return ngServiceBaseFromResource(body);
}

/** Parse IIIF Presentation 2 or 3 manifest: first canvas → Image API service base URL. */
function ngParseManifestImageServiceBase(doc) {
  if (!doc || typeof doc !== 'object') return '';
  try {
    var ctx = doc['@context'];
    var p3 = false;
    if (typeof ctx === 'string') p3 = ctx.indexOf('presentation/3') !== -1;
    else if (Array.isArray(ctx)) {
      for (var ci = 0; ci < ctx.length; ci++) {
        if (String(ctx[ci]).indexOf('presentation/3') !== -1) {
          p3 = true;
          break;
        }
      }
    }
    var typ = doc['@type'] || doc.type;
    if (p3 || typ === 'Manifest' || (typeof typ === 'string' && typ.indexOf('Manifest') !== -1)) {
      var p3b = ngParsePresentation3FirstImageServiceBase(doc);
      if (p3b) return p3b;
    }

    var seq = doc.sequences && doc.sequences[0];
    var cv = seq && seq.canvases && seq.canvases[0];
    var img0 = cv && cv.images && cv.images[0];
    var res = img0 && img0.resource;
    return ngServiceBaseFromResource(res || {});
  } catch (e) {
    return '';
  }
}

var _ngIiifServiceBaseCache = Object.create(null);

/** Match media server expectations (same family of UA as server.js /proxy for ng-london). */
var NG_MANIFEST_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  Referer: 'https://www.nationalgallery.org.uk/',
};

/**
 * Resolve IIIF Image API service base (…/iiif/009-xxXX-0000) from object-level PID via manifest.json.
 */
async function ngFetchIiifImageServiceBase(fetchWithTimeout, objectImagePid) {
  var pid = String(objectImagePid || '').trim();
  if (!pid) return '';
  if (_ngIiifServiceBaseCache[pid]) return _ngIiifServiceBaseCache[pid];
  var manifestUrl = NG_IIIF_BASE + '/' + encodeURIComponent(pid) + '/manifest.json';
  try {
    var r = await fetchWithTimeout(manifestUrl, HTTP_MS, NG_MANIFEST_HEADERS);
    if (!r.ok) return '';
    var doc = await r.json();
    var base = ngParseManifestImageServiceBase(doc);
    if (base) _ngIiifServiceBaseCache[pid] = base;
    return base;
  } catch (e) {
    return '';
  }
}

/**
 * National Gallery, London — public Elasticsearch API (`data.ng.ac.uk`) + IIIF on `media.ng-london.org.uk`.
 */
async function fetchNationalGalleryUk(term, n) {
  try {
    var q = ngNormalizeQuery(term);
    if (!q) return [];
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var qTokens = q.split(/\s+/).filter(Boolean);
    /** OR on each token returns huge irrelevant grids for multi-word astrology/label queries; AND tightens recall. */
    var ngOp = qTokens.length >= 2 ? 'and' : 'or';
    var body = {
      size: Math.min(48, Math.max(want * 3, want)),
      query: {
        bool: {
          filter: [
            { term: { '@datatype.base': 'object' } },
            { term: { 'access.media.public_image': true } },
          ],
          must: [
            {
              simple_query_string: {
                query: q,
                fields: [
                  'title.value^3',
                  'creation.maker.summary.title^2',
                  'subject.summary.title',
                  'description.__short_text',
                ],
                default_operator: ngOp,
                lenient: true,
              },
            },
          ],
        },
      },
    };
    var r = await fetchWithTimeout(NG_ES_SEARCH, HTTP_MS, Object.assign({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }, JSON_ACCEPT), JSON.stringify(body));
    if (!r.ok) return [];
    var data = null;
    try {
      data = await r.json();
    } catch (e) {
      return [];
    }
    var hits = data && data.hits && data.hits.hits;
    if (!hits || !hits.length) return [];
    var candidates = [];
    for (var hi = 0; hi < hits.length; hi++) {
      var src = hits[hi]._source;
      if (!src) continue;
      var altPid = ngPidNgAlternative(src);
      if (!altPid) continue;
      candidates.push({ src: src, altPid: altPid });
    }
    var resolved = await Promise.all(
      candidates.map(function(c) {
        return ngFetchIiifImageServiceBase(fetchWithTimeout, c.altPid).then(function(serviceBase) {
          return { src: c.src, serviceBase: serviceBase };
        });
      })
    );
    var acc = [];
    for (var ri = 0; ri < resolved.length; ri++) {
      var row = resolved[ri];
      if (!row || !row.serviceBase) continue;
      var imgThumb = iiifImage2FullDefaultJpeg(row.serviceBase, '800,');
      var imgFull  = iiifImage2FullDefaultJpeg(row.serviceBase, 'full');
      if (!imgThumb) continue;
      var src = row.src;
      acc.push({
        title: ngExtractTitle(src),
        artist: ngExtractArtist(src),
        date: ngExtractDate(src),
        source: 'National Gallery, London',
        description: ngExtractDescription(src),
        downloadUrl: nationalGalleryLondonImageUrl(imgFull),
        thumbnailUrl: nationalGalleryLondonImageUrl(imgThumb),
        sourceUrl: ngObjectPageUrl(src),
      });
    }
    shuffle(acc);
    return acc.slice(0, want);
  } catch (e) {
    console.warn('fetchNationalGalleryUk error:', e.message || e);
    return [];
  }
}

// ── Tate (GitHub open dataset, static snapshot) ─────────────────────────────
// Dataset last updated 2014 — https://github.com/tategallery/collection — images via media.tate.org.uk.
var _tateRowsCache = null;
var _tateCsvLoading = null;

function tateCsvParseLine(line) {
  var out = [];
  var cur = '';
  var inQ = false;
  for (var i = 0; i < line.length; i++) {
    var c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

function tateNormalizeThumbUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s) return '';
  s = s.replace(/^http:\/\//i, 'https://');
  s = s.replace(/^https:\/\/www\.tate\.org\.uk\/art\/images\//i, 'https://media.tate.org.uk/art/images/');
  return s;
}

/**
 * Tate `media.tate.org.uk` filenames use `work/…/ACCESSION_N.jpg` size tiers. The CSV ships `_8` (~200px wide).
 * `_9` ≈ large preview (~600–900px), `_10` ≈ full resolution for download / lightbox.
 */
function tateImageTierUrl(normalizedUrl, tier) {
  if (!normalizedUrl) return '';
  var t = parseInt(tier, 10);
  if (!(t >= 1 && t <= 15)) t = 9;
  return String(normalizedUrl).replace(/_(\d+)\.(jpe?g)$/i, function(_m, _n, ext) {
    return '_' + t + '.' + String(ext).toLowerCase();
  });
}

function tateNormalizePageUrl(u) {
  if (!u) return '';
  return String(u).trim().replace(/^http:\/\//i, 'https://');
}

function tateTokensMatch(hay, tokens) {
  if (!hay) return false;
  for (var i = 0; i < tokens.length; i++) {
    if (hay.indexOf(tokens[i]) === -1) return false;
  }
  return true;
}

async function tateEnsureRowsLoaded() {
  if (_tateRowsCache) return _tateRowsCache;
  if (_tateCsvLoading) return _tateCsvLoading;
  _tateCsvLoading = (async function() {
    var csvUrl = (typeof process !== 'undefined' && process.env && process.env.TATE_COLLECTION_CSV_URL)
      || 'https://raw.githubusercontent.com/tategallery/collection/master/artwork_data.csv';
    var r = await fetchWithTimeout(csvUrl, TATE_CSV_MS, JSON_ACCEPT);
    if (!r.ok) {
      _tateCsvLoading = null;
      return [];
    }
    var text = await r.text();
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    var lines = text.split(/\r?\n/);
    var rows = [];
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      if (!line) continue;
      var f = tateCsvParseLine(line);
      if (f.length < 20) continue;
      if (li === 0 && /accession_number/i.test(f[1] || '')) continue;
      var thumb = tateNormalizeThumbUrl(f[18]);
      if (!thumb || thumb.indexOf('media.tate.org.uk') === -1) continue;
      rows.push({
        title: f[5] || 'Untitled',
        artist: f[2] || '',
        date: f[6] || '',
        medium: f[7] || '',
        thumb: thumb,
        page: tateNormalizePageUrl(f[19]),
      });
    }
    _tateRowsCache = rows;
    _tateCsvLoading = null;
    return _tateRowsCache;
  })();
  return _tateCsvLoading;
}

/**
 * Tate collection metadata from the public GitHub CSV; thumbnails rewritten to `media.tate.org.uk`.
 * First call downloads ~24MB into memory (cached for the process).
 */
async function fetchTate(term, n) {
  try {
    var q = String(term || '').replace(/[\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!q) return [];
    var want = Math.max(1, Math.min(96, parseInt(n, 10) || 24));
    var words = q.split(/\s+/).filter(function(w) { return w.length > 1; });
    if (!words.length) words = [q];
    var pool = await tateEnsureRowsLoaded();
    if (!pool.length) return [];
    var acc = [];
    for (var i = 0; i < pool.length && acc.length < want * 8; i++) {
      var row = pool[i];
      var hay = (row.title + ' ' + row.artist + ' ' + row.medium + ' ' + row.date).toLowerCase();
      if (!tateTokensMatch(hay, words)) continue;
      acc.push({
        title: row.title,
        artist: row.artist || 'Tate',
        date: row.date,
        source: 'Tate collection (open data)',
        description: row.medium,
        downloadUrl: tateImageTierUrl(row.thumb, 12),
        thumbnailUrl: tateImageTierUrl(row.thumb, 9),
        sourceUrl: row.page || 'https://www.tate.org.uk/',
      });
    }
    shuffle(acc);
    return acc.slice(0, want);
  } catch (e) {
    console.warn('fetchTate error:', e.message || e);
    return [];
  }
}

/**
 * Bibliotheca Palatina Digital — Heidelberg University Library
 * https://digi.ub.uni-heidelberg.de/bpd/
 *
 * The BPD has no keyword search API; we use a curated set of IIIF manifests
 * from the Palatini Germanici / Latini collections and pick random illustrated
 * pages from manuscripts whose topic tags match the incoming search term.
 * IIIF Image API 2.x serves images at any resolution; all content is public domain.
 */
var HEIDELBERG_IIIF_BASE = 'https://digi.ub.uni-heidelberg.de/diglit/iiif/';
var HEIDELBERG_IMG_BASE  = 'https://digi.ub.uni-heidelberg.de/iiif/2/';
var HEIDELBERG_PAGE_BASE = 'https://digi.ub.uni-heidelberg.de/diglit/';

/** Curated BPD manuscripts: id → { label, tags[] }. */
var HEIDELBERG_MANIFESTS = {
  // ── Illuminated & literary (core illustrated codices) ──────────────────────
  cpg848: { label: 'Codex Manesse (Große Heidelberger Liederhandschrift)',
    tags: ['medieval','heraldry','minnesang','poetry','love','knight','tournament','coat of arms','portrait','troubadour'] },
  cpg112: { label: 'Rolandslied',
    tags: ['medieval','epic','roland','knight','crusade','battle','warrior','carolingian'] },
  cpg67:  { label: 'Sigenot',
    tags: ['medieval','epic','giant','hero','knight','battle','Germanic legend'] },
  cpg371: { label: 'Lanzelet',
    tags: ['arthurian','lancelot','knight','court','romance','medieval','quest'] },
  cpg92:  { label: 'Prosa-Lancelot',
    tags: ['arthurian','lancelot','knight','medieval','romance','grail'] },
  cpg143: { label: 'Wilhelm von Österreich',
    tags: ['medieval','romance','German','epic','knight'] },
  cpg154: { label: 'Kaiserchronik; Salomon und Markolf',
    tags: ['chronicle','emperor','history','medieval','saints','biblical'] },
  cpg351: { label: 'Lieder (Minnesang)',
    tags: ['minnesang','medieval','poetry','songs','German literature','courtly love'] },
  cpg359: { label: "Rosengarten zu Worms; Lucidarius",
    tags: ['medieval','German epic','garden','heroic legend','encyclopedia'] },
  cpg60:  { label: 'Historienbibel; Brandans Reise',
    tags: ['biblical','bible','history','pilgrimage','travel','saints','illustrated'] },
  cpg19:  { label: 'AT (Bücher Mose, Josua, Richter)',
    tags: ['biblical','old testament','moses','religious','illustrated manuscript'] },
  cpg148: { label: 'Biblia pauperum; Psalter',
    tags: ['biblical','psalms','religious','illuminated','bible images','poor man bible'] },
  cpg387: { label: 'Hamanus (German)',
    tags: ['medieval','religious','German manuscript'] },
  cpg428: { label: 'Deutsches Brevier (Easter)',
    tags: ['liturgy','easter','religious','psalms','illuminated','breviary'] },
  cpg39:  { label: 'Evangelistar; Marquard von Lindau',
    tags: ['religious','evangelical','lectionary','medieval','illuminated'] },
  // ── Science, natural philosophy, medicine ────────────────────────────────────
  cpg300: { label: 'Das Buch der Natur (Megenberg)',
    tags: ['natural history','nature','animals','plants','science','encyclopedia','fish','birds','minerals','illustrated'] },
  cpg406: { label: 'Buch von den Falken, Habichten, Pferden und Hunden (Münsinger)',
    tags: ['hunting','falconry','hawk','falcon','horses','dogs','animals','nature','heraldry'] },
  cpg218: { label: 'Rezeptsammlungen',
    tags: ['medicine','recipes','herbal','pharmacy','natural remedies','plants','healing'] },
  cpg26:  { label: 'Paracelsus',
    tags: ['alchemy','paracelsus','chemistry','medicine','pharmacy','natural philosophy','occult','esoteric'] },
  // ── Astrology, divination, calendar ─────────────────────────────────────────
  cpg12:  { label: 'Horoskop für Herzog Ludwig IX. von Bayern-Landshut',
    tags: ['astrology','horoscope','astronomy','zodiac','divination','planets','calendar','celestial'] },
  cpg7:   { label: 'Wahrsagebuch',
    tags: ['divination','fortune telling','prophecy','occult','magic','prediction','esoteric'] },
  cpg15:  { label: 'Kalender',
    tags: ['calendar','astrology','astronomy','time','months','almanac'] },
  // ── Law, chronicle, history ───────────────────────────────────────────────
  cpg164: { label: 'Heidelberger Sachsenspiegel',
    tags: ['law','medieval law','illuminated','Saxon law','legal manuscript'] },
  cpg53:  { label: 'Schwabenspiegel',
    tags: ['law','medieval','Swabian law','legal manuscript'] },
  cpg78:  { label: 'Beschreibung des Armbrustschießens Stuttgart 1560',
    tags: ['tournament','heraldry','archery','weapons','arms','crossbow','festival','coats of arms'] },
  cpg130: { label: 'Zeughausinventar von Landshut',
    tags: ['weapons','armoury','heraldry','inventory','military','arms'] },
  // ── Theology, religious literature ───────────────────────────────────────────
  cpg30:  { label: 'Die deutsche Summa Johannis',
    tags: ['theology','religious','manuscript','medieval','Dominican'] },
  cpg50:  { label: 'Bibliothekskatalog',
    tags: ['catalog','library','medieval','manuscript','books'] },
};

/** Cached manifests: id → canvas array (each canvas has image service @id). */
var _heidelbergManifestCache = {};

async function _heidelbergFetchManifest(id) {
  if (_heidelbergManifestCache[id]) return _heidelbergManifestCache[id];
  var url = HEIDELBERG_IIIF_BASE + id + '/manifest';
  var r = await fetchWithTimeout(url, HTTP_MS);
  if (!r.ok) return null;
  var d = await r.json();
  var seqs = d.sequences || [];
  var canvases = (seqs[0] || {}).canvases || [];
  // Skip the first few and last few pages (covers/flyleaves)
  var startSkip = Math.min(4, Math.floor(canvases.length * 0.03));
  var endSkip   = Math.min(4, Math.floor(canvases.length * 0.03));
  var usable = canvases.slice(startSkip, canvases.length - endSkip);
  _heidelbergManifestCache[id] = usable;
  return usable;
}

function _heidelbergImgFromCanvas(canvas) {
  var imgs = canvas.images || [];
  if (!imgs.length) return null;
  var res = imgs[0].resource || {};
  var svcId = (res.service || {})['@id'] || '';
  if (!svcId) {
    // Fall back to direct @id on resource (some canvases omit service)
    var rid = res['@id'] || '';
    if (rid && /iiif\/2\//i.test(rid)) svcId = rid.replace(/\/full\/.*$/, '');
  }
  if (!svcId) return null;
  return {
    downloadUrl: svcId.replace(/\/$/, '') + '/full/max/0/default.jpg',
    thumbnailUrl: svcId.replace(/\/$/, '') + '/full/!500,500/0/default.jpg',
    pageLabel: (canvas.label || '').trim(),
  };
}

async function fetchHeidelberg(term, n) {
  try {
    var want = Math.max(1, Math.min(48, parseInt(n, 10) || 12));
    var q = String(term || '').replace(/[\x00-\x1f]+/g, ' ').replace(/['"]/g, '').toLowerCase().trim();
    // Mesoamerican discovery terms ("maya codex", "aztec calendar") tag-match or fall back to random
    // Palatina folios including Codex Manesse — never useful for pre-Columbian Americas themes.
    if (/\b(maya|mayan|aztec|olmec|zapotec|mixtec|teotihuacan|toltec|mesoamerican|tenochtitlan|quetzalcoatl|mendoza|nuttall|borgia|fejervary)\b/i.test(q)) {
      return [];
    }
    var words = q.split(/[\s,;:+|]+/).filter(function(w) { return w.length > 2; });

    // Score each manifest by tag overlap with query words
    var scored = Object.keys(HEIDELBERG_MANIFESTS).map(function(id) {
      var info = HEIDELBERG_MANIFESTS[id];
      var score = 0;
      words.forEach(function(w) {
        info.tags.forEach(function(t) {
          if (t.indexOf(w) !== -1 || w.indexOf(t.replace(/\s+/g,'').slice(0,6)) !== -1) score++;
        });
        if (info.label.toLowerCase().indexOf(w) !== -1) score += 2;
        if (id.toLowerCase().indexOf(w) !== -1) score++;
      });
      return { id: id, info: info, score: score };
    });

    // Pick from top-scoring group; fall back to full list when nothing matches
    scored.sort(function(a, b) { return b.score - a.score; });
    var pool = scored[0].score > 0
      ? scored.filter(function(x) { return x.score >= scored[0].score * 0.6; })
      : scored;

    shuffle(pool);

    var results = [];
    // Try up to 3 manifests to reach want rows
    for (var mi = 0; mi < Math.min(pool.length, 3) && results.length < want; mi++) {
      var entry = pool[mi];
      var canvases = await _heidelbergFetchManifest(entry.id);
      if (!canvases || !canvases.length) continue;

      // Sample up to (want * 2) random pages so we can filter bad ones
      var sample = canvases.slice();
      shuffle(sample);
      var toTake = Math.min(sample.length, (want - results.length) * 2);

      for (var ci = 0; ci < toTake && results.length < want; ci++) {
        var img = _heidelbergImgFromCanvas(sample[ci]);
        if (!img || !img.downloadUrl) continue;
        var pageLabel = img.pageLabel || ('fol. ' + (ci + 1));
        results.push({
          title: entry.info.label + (pageLabel ? ' – ' + pageLabel : ''),
          artist: 'Heidelberg University Library',
          date: '',
          source: 'Bibliotheca Palatina Digital',
          description: 'Cod. Pal. germ. ' + entry.id.replace(/^cpg/, '') + ', Heidelberg University Library',
          downloadUrl: img.downloadUrl,
          thumbnailUrl: img.thumbnailUrl,
          sourceUrl: HEIDELBERG_PAGE_BASE + entry.id,
        });
      }
    }
    return results;
  } catch (e) {
    console.warn('fetchHeidelberg error:', e.message || e);
    return [];
  }
}

/**
 * Museum Data Service (MDS) — https://museumdata.uk/
 *
 * Unified access to 7.4 million object records from 125+ UK accredited museum
 * collections, with ~1 million records linked to publicly accessible images.
 * Images are served directly from contributing museums' own servers.
 *
 * Authentication: Bearer token obtained from museumdata.uk/object-search/
 *   1. Go to https://museumdata.uk/object-search/
 *   2. Run a broad search (you can leave the query blank and just filter to
 *      images_potentially_available = Public).
 *   3. At the bottom of the results, click "Get an API token", fill the short
 *      form (declare licensing intent), and copy the token.
 *   4. Set the env var  MDS_API_TOKEN=<token>  before starting the server.
 *
 * The token grants authenticated access.  The `q` parameter allows dynamic
 * per-request keyword search across the full licensed corpus.
 *
 * API base: https://mds-data.ciim.k-int.com
 * Spec:     https://mds-data-2.ciim.k-int.com/api/swagger-ui/index.html
 */
var MDS_API_BASE = 'https://mds-data.ciim.k-int.com';

function getMdsToken() {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env.MDS_API_TOKEN || '').trim();
}

/** After a 401, skip further MDS HTTP in this process (bad/expired token wastes a full timeout per task). */
var _mdsAuthRejected = false;

/**
 * Extract the first publicly accessible image URL from a full MDS record's
 * @document.units tree.  Images are hosted by contributing museums; the unit
 * containing the URL may be typed as `ciim/media`, `spectrum/reproduction_*`,
 * or any other museum-specific unit.  We do a breadth-first walk and return
 * the first value that looks like a JPEG/PNG/TIFF URL.
 */
function mdsExtractImageUrl(units) {
  if (!Array.isArray(units)) return '';
  // BFS to avoid deep-recursion; most unit trees are shallow (3–6 levels)
  var queue = units.slice();
  while (queue.length) {
    var u = queue.shift();
    if (!u) continue;
    var val = u.value;
    if (typeof val === 'string') {
      // Full URL with an image extension → use it
      if (/^https?:\/\/.+\.(jpe?g|png|gif|tiff?|webp)/i.test(val)) return val;
      // IIIF image endpoint without extension but with /full/
      if (/^https?:\/\/.+\/full\/[^/]+\/[^/]+\/default\.(jpe?g|png)/i.test(val)) return val;
    }
    if (Array.isArray(u.units)) {
      for (var j = 0; j < u.units.length; j++) queue.push(u.units[j]);
    }
  }
  return '';
}

/** Join a SummaryValue (string[]) into a display string. */
function mdsSummaryText(sv) {
  if (!sv) return '';
  if (Array.isArray(sv)) return sv.filter(Boolean).join('; ');
  return String(sv).trim();
}

async function fetchMDS(term, n) {
  try {
    var token = getMdsToken();
    if (!token) return []; // silently skip when no token is configured
    if (_mdsAuthRejected) return [];

    var want = Math.max(1, Math.min(48, parseInt(n, 10) || 12));
    var q = String(term || '')
      .replace(/[\x00-\x1f]+/g, ' ')
      .replace(/['"]/g, '')
      .trim();
    if (!q) return [];

    // Random offset for variety across repeated calls with the same term
    var maxOffset = 150;
    var offset = Math.floor(Math.random() * maxOffset);

    var searchUrl = MDS_API_BASE + '/api/v2/search'
      + '?q=' + encodeURIComponent(q)
      + '&filter=images_potentially_available:(public)'
      + '&size=' + Math.min(want * 5, 60)
      + '&from=' + offset;

    var authHeaders = {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/json',
      'User-Agent': HTTP_BROWSER_UA,
    };

    var t0 = Date.now();
    var r = await hostRateLimit('mds-data.ciim.k-int.com', function() {
      return fetchWithTimeout(searchUrl, HTTP_MS, authHeaders);
    });
    if (!r.ok) {
      if (r.status === 401) {
        console.warn('fetchMDS: token rejected (401) — check MDS_API_TOKEN');
        _mdsAuthRejected = true;
      }
      return [];
    }
    var body = null;
    try { body = await r.json(); } catch (e) { return []; }

    var records = (body && body.data) || [];
    if (!records.length) {
      // Zero-offset retry when paged-in result was empty
      if (offset > 0) {
        var r2 = await hostRateLimit('mds-data.ciim.k-int.com', function() {
          return fetchWithTimeout(
            MDS_API_BASE + '/api/v2/search?q=' + encodeURIComponent(q)
              + '&filter=images_potentially_available:(public)&size=' + Math.min(want * 5, 60),
            HTTP_MS, authHeaders);
        });
        if (!r2.ok) return [];
        try { body = await r2.json(); } catch (e) { return []; }
        records = (body && body.data) || [];
      }
      if (!records.length) return [];
    }

    shuffle(records);

    var results = [];
    for (var i = 0; i < records.length && results.length < want; i++) {
      var rec = records[i];
      var summary = (rec && rec.summary) || {};
      var admin   = (rec && rec['@admin']) || {};

      // PID is required to fetch the full record for image URLs
      var pid = mdsSummaryText(summary.pid);
      if (!pid) continue;

      // Only process records flagged as having publicly accessible images
      var imgAvail = summary.images_potentially_available || [];
      if (imgAvail.indexOf('public') === -1) continue;

      // Fetch full record to extract the actual image URL
      var getUrl = MDS_API_BASE + '/api/v2/get?pid=' + encodeURIComponent(pid);
      var gr = await hostRateLimit('mds-data.ciim.k-int.com', function() {
        return fetchWithTimeout(getUrl, HTTP_MS, authHeaders);
      });
      if (!gr.ok) continue;
      var fullRec = null;
      try { fullRec = await gr.json(); } catch (e) { continue; }

      var doc = fullRec && fullRec['@document'];
      var imgUrl = doc ? mdsExtractImageUrl(doc.units || []) : '';
      if (!imgUrl) continue;

      var title = mdsSummaryText(summary.title) || mdsSummaryText(summary.object_name) || 'Untitled';
      if (title.length > 200) title = title.slice(0, 200) + '…';

      var description = [
        mdsSummaryText(summary.description),
        mdsSummaryText(summary.object_name),
        mdsSummaryText(summary.technique),
        mdsSummaryText(summary.material),
      ].filter(Boolean).join(' · ').slice(0, 400);

      var collection = mdsSummaryText(summary.collection) || mdsSummaryText(admin.data_source && admin.data_source.organisation);
      var artist = mdsSummaryText(summary.object_production_person);
      var uid = admin.uid || '';
      var sourceUrl = mdsSummaryText(summary.persistent_shareable_link)
        || (uid ? 'https://museumdata.uk/objects/' + uid : '');

      results.push({
        title: title,
        artist: artist || 'Unknown',
        date: '',
        source: 'Museum Data Service' + (collection ? ' — ' + collection.slice(0, 80) : ''),
        description: description,
        downloadUrl: imgUrl,
        thumbnailUrl: imgUrl,
        sourceUrl: sourceUrl,
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchMDS error:', e.message || e);
    return [];
  }
}

/**
 * National Diet Library — Digital Collection (Japan), open API + IIIF.
 * Search: NDL Lab “次世代デジタルライブラリー” Book API (keyword → PIDs).
 * Images: IIIF Presentation 2 manifest on dl.ndl.go.jp (public-domain / out-of-copyright works).
 * Docs: https://lab.ndl.go.jp/service/tsugidigi/apiinfo/ — credit NDL when displaying.
 */
var NDL_LAB_BOOK_SEARCH = 'https://lab.ndl.go.jp/dl/api/book/search';
var NDL_IIIF_MANIFEST = 'https://dl.ndl.go.jp/api/iiif';

/** Japan Search JPS-RDF SPARQL — https://jpsearch.go.jp/static/developer/en.html */
var JPS_SPARQL_URL = 'https://jpsearch.go.jp/rdf/sparql';
/** Aggregated queries can hit Virtuoso ANYTIME limits; allow extra headroom. */
var JPS_HTTP_MS = 24000;

function escapeSparqlStringLiteral(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Tokens that make Virtuoso scan huge label sets (ANYTIME timeout) — never use alone in CONTAINS.
 * See: Japan Search SPARQL — join ?s schema:image ?thumb first, then selective substring match.
 */
var JPS_EXPENSIVE_GENERIC = {
  japanese: 1, woodblock: 1, painting: 1, paintings: 1, drawing: 1, drawings: 1,
  sculpture: 1, museum: 1, collection: 1, archaeological: 1, historical: 1, illustration: 1,
  photograph: 1, exhibition: 1, period: 1, find: 1, object: 1, sacred: 1, temple: 1,
  art: 1, arts: 1, ancient: 1, record: 1, survey: 1, era: 1, style: 1, print: 1, prints: 1,
};

/** Romanized / English keywords that stay selective on JPS (periods, artists, genres). */
var JPS_SELECTIVE_HINT_RE = new RegExp(
  '\\b(ukiyo|nihonga|emakimono|byobu|fusuma|noh|kabuki|netsuke|inro|samurai|bushido|raku|wabi|sabi|bonsai|ikebana|' +
    'heian|nara|kamakura|muromachi|momoyama|edo|meiji|taisho|showa|asuka|kofun|horyuji|shosoin|yamato|rinpa|kano\\b|tosa|satsuma|' +
    'hokusai|hiroshige|kuniyoshi|sharaku|utamaro|sesshu|sesshu toyo|sotatsu|korin|ogata|musashi|zeami)\\b',
  'i'
);

/** Split search text into OR-able tokens — long museum-style phrases rarely match JPS rdfs:label verbatim. */
function jpsTokensForFilter(term) {
  var stop = {
    the: 1, a: 1, an: 1, and: 1, or: 1, of: 1, in: 1, for: 1, to: 1, from: 1, with: 1, by: 1, on: 1, at: 1,
    as: 1, is: 1, are: 1, was: 1, were: 1, be: 1, been: 1, it: 1, its: 1, this: 1, that: 1,
  };
  var full = String(term || '').trim();
  var raw = full
    .replace(/[-–—]+/g, ' ')
    .trim()
    .split(/[\s,;]+/);
  var out = [];
  var i;
  var t;
  var low;
  for (i = 0; i < raw.length; i++) {
    t = raw[i];
    if (!t) continue;
    low = t.toLowerCase();
    if (stop[low]) continue;
    if (low.length < 2) continue;
    out.push(t);
  }
  if (!out.length) {
    t = full;
    if (t.length >= 2) out.push(t.length <= 80 ? t : t.slice(0, 80));
  }
  var seen = Object.create(null);
  var uniq = [];
  for (i = 0; i < out.length; i++) {
    low = out[i].toLowerCase();
    if (seen[low]) continue;
    seen[low] = 1;
    uniq.push(out[i]);
  }
  uniq.sort(function(a, b) {
    return b.length - a.length;
  });
  var selective = [];
  for (i = 0; i < uniq.length; i++) {
    low = uniq[i].toLowerCase();
    if (!JPS_EXPENSIVE_GENERIC[low]) selective.push(uniq[i]);
  }
  if (selective.length) return selective.slice(0, 8);

  var m = full.match(JPS_SELECTIVE_HINT_RE);
  if (m && m[0]) return [m[0]];

  var fullLow = full.toLowerCase();
  var curated = [
    'ukiyo', 'nihonga', 'edo', 'nara', 'heian', 'kamakura', 'muromachi', 'momoyama', 'kofun', 'asuka',
    'samurai', 'shinto', 'hokusai', 'hiroshige', 'kuniyoshi', 'sharaku', 'torii', 'kami', 'bonze',
  ];
  for (i = 0; i < curated.length; i++) {
    if (fullLow.indexOf(curated[i]) !== -1) return [curated[i]];
  }
  if (fullLow.indexOf('japanese') !== -1 || fullLow.indexOf('japan') !== -1) return ['japan'];

  for (i = 0; i < uniq.length; i++) {
    low = uniq[i].toLowerCase();
    if (low.length >= 5 && low.length <= 18 && !JPS_EXPENSIVE_GENERIC[low]) return [uniq[i]];
  }
  for (i = 0; i < uniq.length; i++) {
    low = uniq[i].toLowerCase();
    if (low.length >= 4 && !JPS_EXPENSIVE_GENERIC[low]) return [uniq[i]];
  }
  return uniq.length ? [uniq[0]] : [];
}

function jpsBuildLabelNameFilter(tokens) {
  if (!tokens || !tokens.length) return 'false';
  var parts = [];
  var i;
  for (i = 0; i < tokens.length; i++) {
    var lit = escapeSparqlStringLiteral(tokens[i]);
    parts.push('CONTAINS(STR(?label), "' + lit + '")');
    parts.push('(BOUND(?name) && CONTAINS(STR(?name), "' + lit + '"))');
  }
  return parts.join(' || ');
}

function jpsLargerImageUrl(thumbUrl) {
  var s = String(thumbUrl || '');
  if (!/^https?:/i.test(s)) return s;
  if (/\/full\/!\d+,\d*\//i.test(s)) {
    return s.replace(/\/full\/!\d+,\d*\//i, '/full/!2800,/');
  }
  if (/\/full\/full\/0\/default\.(jpe?g|png)$/i.test(s)) {
    return s.replace(/\/full\/full\//i, '/full/!2800,/');
  }
  return s;
}

function jpsUrlLooksLikeThumbnail(url) {
  var u = String(url || '').toLowerCase();
  if (!u) return false;
  return (
    u.indexOf('thumbnail') !== -1 ||
    u.indexOf('thumb') !== -1 ||
    u.indexOf('/thumb/') !== -1 ||
    u.indexOf('/thumbs/') !== -1 ||
    u.indexOf('size=') !== -1 ||
    u.indexOf('width=') !== -1 ||
    u.indexOf('height=') !== -1 ||
    /[?&](w|width|h|height)=\d{2,4}\b/i.test(u) ||
    /\/(small|tiny|mini)\b/i.test(u)
  );
}

function jpsInferRequestedWidth(url) {
  var u = String(url || '');
  if (!u) return 0;
  // IIIF common forms:
  //   .../full/!820,/0/default.jpg
  //   .../manifest/!820/154000.json   (seen in some Japan Search records)
  var m = u.match(/\/!(\d{2,4})(?:,|\/)/);
  if (m && m[1]) return parseInt(m[1], 10) || 0;
  m = u.match(/[?&](?:w|width)=(\d{2,4})\b/i);
  if (m && m[1]) return parseInt(m[1], 10) || 0;
  return 0;
}

function jpsParsePngSize(buf) {
  if (!buf || buf.length < 24) return null;
  // PNG signature \x89PNG\r\n\x1a\n
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  // IHDR chunk starts at byte 8+4+4 = 16
  var w = (buf[16] << 24) | (buf[17] << 16) | (buf[18] << 8) | buf[19];
  var h = (buf[20] << 24) | (buf[21] << 16) | (buf[22] << 8) | buf[23];
  if (w > 0 && h > 0) return { width: w >>> 0, height: h >>> 0 };
  return null;
}

function jpsParseJpegSize(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null; // SOI
  var i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    // skip fill bytes
    while (i < buf.length && buf[i] === 0xff) i++;
    var marker = buf[i];
    i++;
    // markers without length
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
    if (i + 1 >= buf.length) break;
    var len = (buf[i] << 8) | buf[i + 1];
    if (len < 2) break;
    // SOF markers (baseline/progressive)
    if (
      marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3 ||
      marker === 0xc5 || marker === 0xc6 || marker === 0xc7 ||
      marker === 0xc9 || marker === 0xca || marker === 0xcb ||
      marker === 0xcd || marker === 0xce || marker === 0xcf
    ) {
      if (i + 7 >= buf.length) break;
      var h = (buf[i + 3] << 8) | buf[i + 4];
      var w = (buf[i + 5] << 8) | buf[i + 6];
      if (w > 0 && h > 0) return { width: w, height: h };
      return null;
    }
    i += len;
  }
  return null;
}

async function jpsProbeImageSize(url) {
  try {
    if (!url || !/^https?:\/\//i.test(String(url))) return null;
    var r = await fetchWithTimeout(String(url), 2600, Object.assign({}, JSON_ACCEPT, { Range: 'bytes=0-32767' }));
    if (!r || !r.ok) return null;
    var ab = await r.arrayBuffer();
    var buf = Buffer.from(ab);
    return jpsParsePngSize(buf) || jpsParseJpegSize(buf);
  } catch (e) {
    return null;
  }
}

var JPS_DOC_LIKE_RE = new RegExp(
  '\\b(def\\.?\\s*doc\\.?\\s*no\\.?|pros\\.?\\s*doc\\.?\\s*no\\.?|proc\\.?\\s*doc\\.?\\s*no\\.?|court\\s*exh\\.?\\s*no\\.?|report\\b|reprinted\\b|minutes\\b|memorandum\\b|telegram\\b|letter\\b|newspaper\\b|journal\\b|bulletin\\b|ordinance\\b|regulation\\b|proclamation\\b|decree\\b|circular\\b|proceedings\\b|transcript\\b|hearing\\b|testimony\\b|deposition\\b|affidavit\\b|petition\\b|brief\\b|catalogue\\b|catalog\\b|inventory\\b|register\\b)\\b' +
    '|(文書|資料|史料|書簡|手紙|日記|新聞|報告|公文書|議事録|電報|目録|台帳|帳簿|記録|通達|布告|法令|規則|検閲|ゲラ|夕刊|朝刊)',
  'i'
);

var JPS_STRONG_DOC_RE = new RegExp(
  '\\b(def\\.?\\s*doc\\.?\\s*no\\.?|pros\\.?\\s*doc\\.?\\s*no\\.?|proc\\.?\\s*doc\\.?\\s*no\\.?|court\\s*exh\\.?\\s*no\\.?|report\\s*no\\.?|interview\\s*report|index\\s*section|transcript\\b|memorandum\\b|minutes\\b|inventory\\b|register\\b|catalogue\\b|catalog\\b|seminar\\b|participants\\b|witness\\b|statement\\b|ussbs\\b)\\b' +
    '|(公文書|議事録|電報|報告書)',
  'i'
);

var JPS_ART_OBJECT_RE = new RegExp(
  '\\b(painting|print|ukiyo|ukiyo-e|woodblock|hanga|surimono|emaki|scroll|byobu|screen|lacquer|ceramic|porcelain|pottery|bronze|sculpture|mask|kimono|textile|sword|armou?r|helmet|vase|bowl|tea\\s*bowl|netsuke|inro|photograph|photo)\\b' +
    '|(絵画|絵|浮世絵|版画|木版|錦絵|摺物|絵巻|巻物|掛軸|屏風|扇|工芸|漆|陶器|磁器|焼物|青磁|白磁|彫刻|仏像|像|面|能面|着物|織|染|刀|剣|甲冑|兜|香炉|花瓶|壺|茶碗|皿)',
  'i'
);

function jpsLooksLikeLibraryDocumentHost(url) {
  try {
    var u = new URL(String(url || ''));
    var h = (u.hostname || '').toLowerCase();
    var p = (u.pathname || '').toLowerCase();
    // NDL IIIF + similar library endpoints tend to be page scans / reports.
    if (h === 'dl.ndl.go.jp' || h.endsWith('.ndl.go.jp')) return true;
    if (p.indexOf('/api/iiif/') !== -1) return true;
    if (p.indexOf('manifest') !== -1 && (h.indexOf('dl.ndl') !== -1 || h.indexOf('ndl') !== -1)) return true;
    // Some catalog manifests are almost always book/page material.
    if (p.indexOf('/db/books/') !== -1 || p.indexOf('/opac/opac_link/') !== -1) return true;
  } catch (e) {}
  return false;
}

function jpsBindingUri(bindings, key) {
  var x = bindings && bindings[key];
  return x && x.type === 'uri' ? String(x.value) : '';
}

function jpsBindingLiteral(bindings, key) {
  var x = bindings && bindings[key];
  if (!x) return '';
  if (x.type === 'literal' || x.type === 'typed-literal') return String(x.value);
  return '';
}

async function fetchJapanSearch(term, n) {
  try {
    var want = Math.max(1, Math.min(40, parseInt(n, 10) || 12));
    var q = String(term || '')
      .replace(/[\x00-\x1f]+/g, ' ')
      .replace(/['"]/g, '')
      .trim();
    if (q.length < 2) return [];
    var tokens = jpsTokensForFilter(q.slice(0, 220));
    if (!tokens.length) return [];
    var matchExpr = jpsBuildLabelNameFilter(tokens);
    var sparql =
      'PREFIX schema: <http://schema.org/>\n' +
      'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n' +
      'PREFIX jps: <https://jpsearch.go.jp/term/property#>\n' +
      'SELECT ?s ?label ?thumb ?creator ?page ?date WHERE {\n' +
      '  ?s schema:image ?thumb ;\n' +
      '     rdfs:label ?label .\n' +
      '  OPTIONAL { ?s schema:name ?name . }\n' +
      '  FILTER( ' + matchExpr + ' )\n' +
      '  OPTIONAL { ?s schema:creator/schema:name ?creator . }\n' +
      '  OPTIONAL { ?s schema:datePublished ?date . }\n' +
      '  OPTIONAL { ?s jps:accessInfo/schema:url ?page . }\n' +
      '} LIMIT ' + Math.min(80, want * 5) + '\n';

    var r = await fetchWithTimeout(
      JPS_SPARQL_URL,
      JPS_HTTP_MS,
      {
        Accept: 'application/sparql-results+json',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': HTTP_BROWSER_UA,
      },
      'query=' + encodeURIComponent(sparql)
    );
    if (!r.ok) return [];

    var data;
    try {
      data = await r.json();
    } catch (e) {
      return [];
    }
    var rows = data && data.results && data.results.bindings;
    if (!Array.isArray(rows) || !rows.length) return [];

    var seen = Object.create(null);
    var candidates = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      var b = rows[i];
      var itemUri = jpsBindingUri(b, 's');
      var thumb = jpsBindingUri(b, 'thumb');
      if (!itemUri || !thumb) continue;
      var thumbOk = /\.(jpe?g|png)$/i.test(thumb) || /\/default\.(jpe?g|png)/i.test(thumb);
      if (!thumbOk) continue;
      if (seen[itemUri]) continue;
      seen[itemUri] = true;
      candidates.push(b);
    }
    if (!candidates.length) return [];

    shuffle(candidates);
    var results = [];
    var sizeProbes = 0;
    for (i = 0; i < candidates.length && results.length < want; i++) {
      var row = candidates[i];
      var itemUri = jpsBindingUri(row, 's');
      var label = jpsBindingLiteral(row, 'label').replace(/\s+/g, ' ').trim().slice(0, 220);
      var creator = jpsBindingLiteral(row, 'creator').replace(/\s+/g, ' ').trim().slice(0, 160);
      var dateStr = jpsBindingLiteral(row, 'date').replace(/\s+/g, ' ').trim().slice(0, 64);
      var page = jpsBindingUri(row, 'page');
      var tUrl = jpsBindingUri(row, 'thumb');
      var dl = jpsLargerImageUrl(tUrl);
      // Enforce minimum usable size: if we couldn't upscale beyond the provided thumb URL
      // and it looks like a thumbnail endpoint, skip it (detail view will be pixelated).
      if (dl === tUrl && jpsUrlLooksLikeThumbnail(tUrl)) continue;
      // If the URL itself encodes a small requested width, skip (these render tiny in lightbox).
      // Prefer dropping rather than showing postage-stamp results.
      var wDl = jpsInferRequestedWidth(dl);
      if (wDl && wDl < 1200) continue;
      // If we can't infer size from the URL, probe the image header (Range GET) and reject tiny sources.
      if (!wDl && sizeProbes < 10) {
        sizeProbes++;
        var sz = await jpsProbeImageSize(dl);
        if (sz && sz.width && sz.width < 1200) continue;
        if (sz && sz.height && sz.height < 900) continue;
      } else if (!wDl) {
        // When we can't probe (budget), prefer skipping unknown-size images to avoid tiny lightbox renders.
        continue;
      }
      // Prefer artworks/objects over scanned documents (Japan Search aggregates many documents).
      if (label) {
        if (jpsLooksLikeLibraryDocumentHost(page) || jpsLooksLikeLibraryDocumentHost(itemUri)) continue;
        if (JPS_STRONG_DOC_RE.test(label)) continue;
        var isDocLike = JPS_DOC_LIKE_RE.test(label);
        if (isDocLike && !JPS_ART_OBJECT_RE.test(label)) continue;
      }

      var descParts = [];
      if (page && page.indexOf('jpsearch.go.jp') === -1) descParts.push(page);
      if (dateStr) descParts.push(dateStr);

      results.push({
        title: label || 'Untitled',
        artist: creator || 'Japan Search',
        date: dateStr,
        source: 'Japan Search',
        description: descParts.join(' · ').slice(0, 220),
        downloadUrl: dl,
        thumbnailUrl: tUrl,
        sourceUrl: itemUri,
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchJapanSearch error:', e.message || e);
    return [];
  }
}

function gallicaCqlClean(term) {
  var q = String(term || '')
    .replace(/[\x00-\x1f]+/g, ' ')
    .replace(/["'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!q) return '';
  if (q.length > 100) q = q.slice(0, 100).trim();
  return q;
}

function gallicaDecodeXmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, function(full, n) {
      var c = parseInt(n, 10);
      if (!isNaN(c) && c >= 32 && c < 0x110000) return String.fromCharCode(c);
      return full;
    });
}

/**
 * Gallica (BnF) — SRU 1.2 search documented via https://api.bnf.fr/ (Gallica recherche).
 * Restricts to still images and prefers French "domaine public" rights; falls back to type=image only.
 */
async function fetchGallica(term, n) {
  try {
    var q = gallicaCqlClean(term);
    if (!q) return [];
    var want = Math.max(1, Math.min(40, parseInt(n, 10) || 12));
    var maxRec = Math.min(50, Math.max(12, want * 4));
    var cqlPd = '(gallica all "' + q + '") and (dc.type all "image") and (dc.rights all "domaine public")';
    var cqlImg = '(gallica all "' + q + '") and (dc.type all "image")';

    async function gallicaSru(cql, startRecord) {
      var start = Math.max(1, parseInt(startRecord, 10) || 1);
      var url = 'https://gallica.bnf.fr/SRU?operation=searchRetrieve&version=1.2&maximumRecords=' + maxRec
        + '&startRecord=' + start
        + '&query=' + encodeURIComponent(cql);
      var r = await fetchWithTimeout(url, HTTP_MS, GALLICA_SRU_HEADERS);
      if (!r.ok) return '';
      return r.text();
    }

    function gallicaParseTotal(xmlStr) {
      var m = xmlStr && xmlStr.match(/<srw:numberOfRecords>(\d+)<\/srw:numberOfRecords>/);
      return m ? parseInt(m[1], 10) : 0;
    }

    // Always page from 1 first: a random startRecord (old behaviour) could land past the last hit
    // for small result sets, yielding zero <srw:record> even when numberOfRecords > 0.
    var xml = await gallicaSru(cqlPd, 1);
    var total = gallicaParseTotal(xml);
    var cqlActive = cqlPd;
    if (total === 0) {
      xml = await gallicaSru(cqlImg, 1);
      cqlActive = cqlImg;
      total = gallicaParseTotal(xml);
    }
    if (!xml || xml.indexOf('<srw:record>') === -1) return [];
    if (total > maxRec && randomIntBelow(100) < 42) {
      var span = Math.max(0, total - maxRec);
      if (span > 0) {
        var startAlt = 1 + randomIntBelow(Math.min(500, span + 1));
        if (startAlt > 1) {
          var xmlAlt = await gallicaSru(cqlActive, startAlt);
          if (xmlAlt && xmlAlt.indexOf('<srw:record>') !== -1) xml = xmlAlt;
        }
      }
    }

    var chunks = xml.split('<srw:record>');
    var candidates = [];
    var ci;
    for (ci = 1; ci < chunks.length; ci++) {
      var block = chunks[ci].split('</srw:record>')[0];
      if (!block) continue;
      var extraM = block.match(/<srw:extraRecordData>([\s\S]*?)<\/srw:extraRecordData>/);
      var extra = extraM ? extraM[1] : '';
      var thumb = (extra.match(/<thumbnail>([^<]+)<\/thumbnail>/) || [])[1] || '';
      var medres = (extra.match(/<medres>([^<]+)<\/medres>/) || [])[1] || '';
      var highres = (extra.match(/<highres>([^<]+)<\/highres>/) || [])[1] || '';
      var link = (extra.match(/<link>([^<]+)<\/link>/) || [])[1] || '';
      var dataM = block.match(/<srw:recordData>([\s\S]*?)<\/srw:recordData>/);
      var data = dataM ? dataM[1] : '';
      var titleRaw = (data.match(/<dc:title>([^<]*)<\/dc:title>/) || [])[1] || '';
      var title = gallicaDecodeXmlEntities(titleRaw).trim() || 'Untitled';
      var creatorRaw = (data.match(/<dc:creator>([^<]*)<\/dc:creator>/) || [])[1] || '';
      var creator = gallicaDecodeXmlEntities(creatorRaw).trim();
      var dateRaw = (data.match(/<dc:date>([^<]*)<\/dc:date>/) || [])[1] || '';
      var dateStr = gallicaDecodeXmlEntities(dateRaw).trim();
      var download = medres || highres || thumb;
      if (!download) continue;
      if (!thumb) thumb = download;
      var sourceUrl = link;
      if (!sourceUrl) {
        var idm = data.match(/https:\/\/gallica\.bnf\.fr\/ark:\/12148\/[a-z0-9]+/i);
        if (idm) sourceUrl = idm[0];
      }
      if (!sourceUrl) {
        sourceUrl = String(download).replace(/\.(medres|highres|lowres|thumbnail)$/i, '');
      }
      candidates.push({
        title: title,
        artist: creator || 'Unknown',
        date: dateStr,
        source: 'Gallica (BnF)',
        description: '',
        downloadUrl: proxyImageUrl(download),
        thumbnailUrl: proxyImageUrl(thumb),
        sourceUrl: sourceUrl,
      });
    }
    shuffle(candidates);
    return candidates.slice(0, want);
  } catch (e) {
    console.warn('fetchGallica error:', e.message || e);
    return [];
  }
}

var _tePapaGuest = { headers: null, expires: 0 };

function tePapaApiKey() {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env.TEPAPA_API_KEY || process.env.TE_PAPA_API_KEY || '').trim();
}

/**
 * Te Papa data API — https://data.tepapa.govt.nz/collection/search — uses `x-api-key` when
 * `TEPAPA_API_KEY` is set; otherwise exchanges a one-time guest JWT (cached ~50 min). See
 * https://www.tepapa.govt.nz/learn/research/datasets/collections-api
 */
async function tePapaAuthHeaders() {
  var key = tePapaApiKey();
  var base = { Accept: 'application/json', 'User-Agent': HTTP_BROWSER_UA };
  if (key) {
    return Object.assign({ 'x-api-key': key }, base);
  }
  if (_tePapaGuest.expires > Date.now() && _tePapaGuest.headers) {
    return _tePapaGuest.headers;
  }
  var r = await fetchWithTimeout('https://data.tepapa.govt.nz/collection/search?q=collection&size=1', HTTP_MS, base);
  var j = {};
  try {
    j = await r.json();
  } catch (e) {}
  if (j.guestToken) {
    var h = Object.assign({ Authorization: 'Bearer ' + j.guestToken }, base);
    _tePapaGuest = { headers: h, expires: Date.now() + 50 * 60 * 1000 };
    return h;
  }
  return null;
}

function tePapaQueryClean(term) {
  var t = String(term || '')
    .replace(/[\x00-\x1f]+/g, ' ')
    .replace(/[:/\\^~*?"(){}\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return '';
  if (t.length > 160) t = t.slice(0, 160).trim();
  return t;
}

function tePapaReprUsable(img) {
  if (!img || !img.contentUrl) return false;
  var perms = img.facetPermissionType;
  if (Array.isArray(perms) && perms.indexOf('Unrestricted') !== -1) return true;
  if (img.rights && img.rights.allowsDownload) return true;
  return false;
}

function tePapaArtistFromObject(o) {
  try {
    var p = o.production && o.production[0];
    if (!p) return 'Unknown';
    var c = p.contributor;
    if (c && c.title) return String(c.title).trim().slice(0, 200);
    if (p.title) return String(p.title).trim().slice(0, 200);
  } catch (e) {}
  return 'Unknown';
}

function tePapaStripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Prefer catalogue text; never surface rights labels (e.g. "No Known Copyright Restrictions") as the blurb. */
function tePapaDescriptionFromObject(o) {
  var raw = (o && (o.description || o.physicalDescription || o.summary)) || '';
  var plain = tePapaStripHtml(raw);
  plain = plain.replace(/\bno known copyright restrictions\b/gi, '').replace(/\s+/g, ' ').trim();
  if (plain.length >= 12) return plain.slice(0, 220);
  var lab = o && o.collectionLabel ? String(o.collectionLabel).trim() : '';
  if (lab && plain) return (plain + ' · ' + lab).slice(0, 220);
  return (plain || lab).slice(0, 220);
}

/**
 * Tier 1–2 only: collection-scoped Lucene. Tier 0 (all other themes): no query — an unscoped
 * `term AND type:Object…` search hits the full catalogue and yields irrelevant rows for European art, etc.
 */
function tePapaQueriesForKeyword(kw, themeKey) {
  var typeRights = ' AND type:Object AND hasRepresentation.facetPermissionType:Unrestricted';
  function wrapPhrase(phrase) {
    return '(' + String(phrase).replace(/\(/g, ' ').replace(/\)/g, ' ').replace(/\s+/g, ' ').trim() + ')';
  }
  var tier = tepapaThemeEntry.tepapaTierForTheme(themeKey);
  var out = [];
  var seen = Object.create(null);
  function pushQ(q) {
    if (!q || seen[q]) return;
    seen[q] = 1;
    out.push(q);
  }

  var wfull = wrapPhrase(kw);
  if (tier === 1) {
    pushQ(wfull + ' AND collection:PacificCultures' + typeRights);
  } else if (tier === 2) {
    pushQ(wfull + ' AND (collection:PacificCultures OR collection:Photography)' + typeRights);
  }
  return out;
}

async function fetchTePapa(term, n, themeKey) {
  try {
    if (tepapaThemeEntry.tepapaTierForTheme(themeKey) <= 0) return [];
    var kw = tePapaQueryClean(term);
    if (!kw) return [];
    var want = Math.max(1, Math.min(40, parseInt(n, 10) || 12));
    var headers = await tePapaAuthHeaders();
    if (!headers) return [];
    var pageSize = Math.min(50, Math.max(12, want * 4));
    var fields = 'id,type,title,description,physicalDescription,summary,hasRepresentation,production,collectionLabel';
    var queries = tePapaQueriesForKeyword(kw, themeKey);
    if (!queries.length) return [];
    var baseUrl = 'https://data.tepapa.govt.nz/collection/search?size=' + pageSize + '&from=0&fields=' + encodeURIComponent(fields) + '&q=';
    var runOne = function(q) {
      return fetchWithTimeout(baseUrl + encodeURIComponent(q), TE_PAPA_HTTP_MS, headers)
        .then(function(resp) {
          if (!resp || !resp.ok) return null;
          return resp.json();
        })
        .catch(function() { return null; });
    };
    var payloads = await Promise.all(queries.map(runOne));
    var data = null;
    var results = null;
    var q = queries[0];
    var qi;
    for (qi = 0; qi < payloads.length; qi++) {
      var j = payloads[qi];
      if (j && j.results && j.results.length) {
        data = j;
        q = queries[qi];
        results = j.results;
        break;
      }
    }
    if (!results || !results.length) return [];
    // Second HTTP for random `from` added ~8–14s latency per Te Papa task; shuffle first page instead.
    shuffle(results);
    var out = [];
    var i;
    for (i = 0; i < results.length && out.length < want; i++) {
      var o = results[i];
      if (!o || o.type !== 'Object' || !o.id) continue;
      var reps = o.hasRepresentation;
      if (!Array.isArray(reps) || !reps.length) continue;
      var ri;
      var picked = null;
      for (ri = 0; ri < reps.length; ri++) {
        if (tePapaReprUsable(reps[ri])) {
          picked = reps[ri];
          break;
        }
      }
      if (!picked) continue;
      var thumb = picked.thumbnailUrl || picked.previewUrl || picked.contentUrl;
      var dl = picked.previewUrl || picked.contentUrl;
      if (!thumb || !dl) continue;
      var title = (o.title && String(o.title).trim()) || 'Untitled';
      var artist = tePapaArtistFromObject(o);
      var dateStr = '';
      try {
        var p0 = o.production && o.production[0];
        if (p0 && p0.createdDate) dateStr = String(p0.createdDate);
        else if (p0 && p0.verbatimCreatedDate) dateStr = String(p0.verbatimCreatedDate).slice(0, 64);
      } catch (e2) {}
      var descBlurb = tePapaDescriptionFromObject(o);
      out.push({
        title: title,
        artist: artist,
        date: dateStr,
        source: 'Te Papa Tongarewa',
        description: descBlurb,
        downloadUrl: dl,
        thumbnailUrl: thumb,
        sourceUrl: 'https://collections.tepapa.govt.nz/object/' + encodeURIComponent(String(o.id)),
      });
    }
    return out;
  } catch (e) {
    console.warn('fetchTePapa error:', e.message || e);
    return [];
  }
}

async function fetchNdlDigitalCollection(term, n) {
  try {
    var want = Math.max(1, Math.min(40, parseInt(n, 10) || 12));
    var q = String(term || '')
      .replace(/[\x00-\x1f]+/g, ' ')
      .replace(/['"]/g, '')
      .trim();
    if (!q) return [];

    var searchUrl = NDL_LAB_BOOK_SEARCH
      + '?keyword=' + encodeURIComponent(q.slice(0, 118))
      + '&size=' + Math.min(45, want * 5);

    var r = await fetchWithTimeout(searchUrl, HTTP_MS, {
      Accept: 'application/json',
      'User-Agent': HTTP_BROWSER_UA,
    });
    if (!r.ok) return [];

    var data;
    try {
      data = await r.json();
    } catch (e) {
      return [];
    }
    var list = (data && data.list) || [];
    if (!list.length) return [];

    shuffle(list);
    var results = [];
    var i;
    for (i = 0; i < list.length && results.length < want; i++) {
      var item = list[i];
      var pid = item && item.id;
      if (!pid) continue;

      var manUrl = NDL_IIIF_MANIFEST + '/' + encodeURIComponent(String(pid)) + '/manifest.json';
      var mr = await fetchWithTimeout(manUrl, HTTP_MS, {
        Accept: 'application/json',
        'User-Agent': HTTP_BROWSER_UA,
      });
      if (!mr.ok) continue;

      var man;
      try {
        man = await mr.json();
      } catch (e2) {
        continue;
      }
      var seq = man && man.sequences && man.sequences[0];
      var canvases = seq && seq.canvases;
      if (!Array.isArray(canvases) || !canvases.length) continue;

      var sample = canvases.slice();
      shuffle(sample);

      var si;
      var pickedUrl = '';
      var pageLabel = '';
      for (si = 0; si < Math.min(sample.length, 16); si++) {
        var cv = sample[si];
        var res = cv && cv.images && cv.images[0] && cv.images[0].resource;
        var idUrl = res && res['@id'];
        if (!idUrl || !/\.(jpe?g|png)$/i.test(String(idUrl))) continue;
        pickedUrl = String(idUrl);
        pageLabel = (cv && cv.label) ? String(cv.label).trim() : '';
        break;
      }
      if (!pickedUrl) continue;

      var thUrl = pickedUrl.replace(
        /\/full\/full\/0\/default\.(jpe?g|png)$/i,
        '/full/!420,/0/default.$1'
      );
      var dlUrl = pickedUrl.replace(
        /\/full\/full\/0\/default\.(jpe?g|png)$/i,
        '/full/!2000,/0/default.$1'
      );

      var titleBase = String(man.label || item.title || 'Untitled').replace(/\s+/g, ' ').trim().slice(0, 200);
      var title = titleBase + (pageLabel ? ' — ' + pageLabel.slice(0, 48) : '');

      var who = String(item.responsibility || '').split('||')[0].replace(/\s+/g, ' ').trim().slice(0, 120);

      results.push({
        title: title,
        artist: who || 'National Diet Library',
        date: item.publishyear ? String(item.publishyear) : '',
        source: 'National Diet Library (Digital Collection)',
        description: [item.publisher, item.callNo].filter(Boolean).join(' · ').slice(0, 220),
        downloadUrl: dlUrl,
        thumbnailUrl: thUrl,
        sourceUrl: 'https://dl.ndl.go.jp/info:ndljp/pid/' + encodeURIComponent(String(pid)),
      });
    }
    return results;
  } catch (e) {
    console.warn('fetchNdlDigitalCollection error:', e.message || e);
    return [];
  }
}

// ── CrossAsia DLLM (Lao manuscripts) ─────────────────────────────────────────
// Search stack references this fetcher in ALL_SOURCES / SOURCE_MAP; it must be a real function
// with a `.name` or scheduling throws when checking "every archive attempted" mid-run.
// Replace with HTTP integration when the CrossAsia endpoint is available.
async function fetchCrossAsiaDllm(_query, _n, _opts) {
  return [];
}

// ── MAIN SEARCH ──────────────────────────────────────────

module.exports = { shuffle, cleanWikiMeta, fetchWithTimeout, proxyImageUrl, cleanUrl, imageUrlFingerprint, setBulkDesperateRelax, setApiDebugSink, clearApiDebugSink, setSearchAbortSignal, fetchMet, fetchChicago, fetchCleveland, fetchHarvard, fetchWellcome, fetchRijks, fetchWikimedia, fetchWikimediaCategory, fetchMfa, fetchDPLA, fetchNGA, fetchEuropeana, fetchWalters, fetchBHL, fetchFlickrCommons, fetchSmithsonian, fetchMIA, fetchSMK, fetchDigitalNZ, fetchScienceHistory, fetchPolona, fetchGallica, fetchTePapa, fetchBSB, fetchFinna, fetchRISD, fetchOpenverse, fetchInternetArchive, fetchHistorypin, fetchBrooklyn, fetchNypl, fetchVatican, fetchPrinceton, fetchFitzwilliam, fetchGetty, fetchBritishMuseumGetty, fetchYale, fetchBodleian, fetchNationalGalleryUk, fetchTate, fetchHeidelberg, fetchMDS, fetchNdlDigitalCollection, fetchJapanSearch, fetchCrossAsiaDllm };
