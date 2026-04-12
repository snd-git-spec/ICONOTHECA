'use strict';

const crypto = require('crypto');

/**
 * Uniform index in [0, n) — prefer crypto for mosaic variety across process lifetime.
 */
function randBelow(n) {
  if (n <= 0) return 0;
  if (n === 1) return 0;
  if (typeof crypto.randomInt === 'function') {
    try {
      return crypto.randomInt(0, n);
    } catch (e) {}
  }
  return Math.floor(Math.random() * n);
}

/** Fisher–Yates with crypto indices — avoids Math.random + fixed stratified order feeling “same every time”. */
function mosaicShuffle(arr) {
  if (!arr || arr.length < 2) return arr;
  var i;
  var j;
  var t;
  for (i = arr.length - 1; i > 0; i--) {
    j = randBelow(i + 1);
    t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

/**
 * One random result from museum/API backends (no local collection or prior search).
 * GET /api/mosaic/next — expanded theme pools + round-robin over **non-Europeana** museum APIs
 * (many legacy fetch* names are Europeana-backed; they are not used for mosaic).
 * Optional `exclude` query: comma-separated fingerprints (same as imageUrlFingerprint / sourceUrl keys) to reduce repeats.
 */

const { THEMES } = require('./config/themes');
const {
  expandedTermsAndAnchorsMergedForTheme,
  getAllExpandedSearchTermsDeduped,
} = require('./config/theme-term-pool');
const s = require('./sources');

/**
 * Mosaic only: archives whose implementation does **not** call the Europeana Record API.
 * Many SLIDESHOW_FETCHERS names (DPLA, NGA, Harvard, Rijks, BSB, DigitalNZ, RISD, Openverse, …)
 * are Europeana-backed — they dominated the old “round robin” and looked like one aggregator.
 */
var MOSAIC_FETCHERS_DIRECT = [
  s.fetchMet, s.fetchChicago, s.fetchCleveland, s.fetchWellcome, s.fetchWikimedia, s.fetchMfa,
  s.fetchWalters, s.fetchBHL, s.fetchFlickrCommons, s.fetchSmithsonian, s.fetchMIA, s.fetchSMK,
  s.fetchScienceHistory, s.fetchPolona, s.fetchFinna,
  s.fetchInternetArchive, s.fetchHistorypin, s.fetchBrooklyn, s.fetchNypl, s.fetchVatican,
  s.fetchPrinceton, s.fetchGetty, s.fetchBritishMuseumGetty, s.fetchYale, s.fetchBodleian,
  s.fetchNationalGalleryUk, s.fetchTate,
];

function mosaicFetcherRing() {
  var ring = MOSAIC_FETCHERS_DIRECT.slice();
  mosaicShuffle(ring);
  return ring;
}

/** Random archive each try — avoids a fixed “first museum in shuffled ring” dominating session starts. */
function pickMosaicFetcher() {
  var ring = mosaicFetcherRing();
  return ring[randBelow(ring.length)];
}

function workMatchesExclude(w, excludeSet) {
  if (!excludeSet || !excludeSet.size) return false;
  var a = s.imageUrlFingerprint(w.downloadUrl || '');
  var b = s.imageUrlFingerprint(w.thumbnailUrl || '');
  if (a && excludeSet.has(a)) return true;
  if (b && excludeSet.has(b)) return true;
  if (w.sourceUrl) {
    try {
      var g = String(w.sourceUrl).split('?')[0].toLowerCase();
      if (g && excludeSet.has('s:' + g.slice(0, 260))) return true;
    } catch (e) {}
  }
  return false;
}

/** Rolling server-side image fingerprints so successive /api/mosaic/batch calls avoid repeats even when the client exclude= string is short or mismatched. */
var MOSAIC_SERVER_RECENT_FP = [];
var MOSAIC_SERVER_RECENT_MAX = 4000;

function mergeBatchExcludeWithServerRecent(clientSet) {
  var merged = new Set();
  if (clientSet && clientSet.size) {
    clientSet.forEach(function(x) {
      merged.add(x);
    });
  }
  var i;
  for (i = 0; i < MOSAIC_SERVER_RECENT_FP.length; i++) {
    merged.add(MOSAIC_SERVER_RECENT_FP[i]);
  }
  return merged;
}

function mosaicServerRecentPush(fp) {
  if (!fp) return;
  MOSAIC_SERVER_RECENT_FP.push(fp);
  while (MOSAIC_SERVER_RECENT_FP.length > MOSAIC_SERVER_RECENT_MAX) {
    MOSAIC_SERVER_RECENT_FP.shift();
  }
}

function recordMosaicBatchReturnedWorks(works) {
  if (!works || !works.length) return;
  var i;
  var w;
  var a;
  var b;
  for (i = 0; i < works.length; i++) {
    w = works[i];
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if (a) mosaicServerRecentPush(a);
    if (b && b !== a) mosaicServerRecentPush(b);
  }
}

var THEME_KEYS = Object.keys(THEMES);

function pickRandom(arr) {
  if (!arr || !arr.length) return undefined;
  return arr[randBelow(arr.length)];
}

function themeLabel(themeKey) {
  var t = THEMES[themeKey];
  if (t && typeof t === 'object' && !Array.isArray(t) && t.label) return t.label;
  return String(themeKey || '').replace(/_/g, ' ');
}

/** Per-theme pool — cached; built from theme-term-pool (same merged terms ∪ anchors as search). */
var MOSAIC_TERM_POOL_CACHE = Object.create(null);
function mosaicTermPoolForTheme(themeKey) {
  if (MOSAIC_TERM_POOL_CACHE[themeKey]) return MOSAIC_TERM_POOL_CACHE[themeKey];
  var pool = expandedTermsAndAnchorsMergedForTheme(themeKey).slice();
  if (!pool.length) pool.push(String(themeKey).replace(/_/g, ' '));
  MOSAIC_TERM_POOL_CACHE[themeKey] = pool;
  return pool;
}

function randomThemeKey() {
  return pickRandom(THEME_KEYS);
}

function randomTermForMosaic(themeKey) {
  return pickRandom(mosaicTermPoolForTheme(themeKey));
}

/**
 * One search string per parallel slot: **independent uniform draws** from the full merged catalog
 * (`getAllExpandedSearchTermsDeduped`), usually **two** terms concatenated so the query point in
 * term-space is (N²)-scale, not N. Random terms alone still hit **ranked** API results — pair with
 * per-slot Commons/Europeana offset jitter in `runSourceWithTimeout`.
 */
function mosaicBatchRandomSearchString(usedLower) {
  var flat = getAllExpandedSearchTermsDeduped();
  if (!flat.length) return 'art';
  var poolLen = flat.length;
  var tries = 0;
  var q;
  var low;
  var a;
  var b;
  while (tries < 280) {
    tries++;
    a = flat[randBelow(poolLen)];
    if (randBelow(10) < 7) {
      b = flat[randBelow(poolLen)];
      q = (String(a || '').trim() + ' ' + String(b || '').trim()).trim();
    } else {
      q = String(a || '').trim();
    }
    if (!q) continue;
    if (q.length > 118) {
      q = q.slice(0, 115) + '…';
    }
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  q = String(flat[randBelow(poolLen)] || 'art').trim();
  return q;
}

/**
 * Single random term from the merged catalog — Commons/Europeana match this reliably; compound
 * strings are often too narrow and return few rows (felt like “one tile every few seconds”).
 */
function mosaicBatchSingleRandomTerm(usedLower) {
  var flat = getAllExpandedSearchTermsDeduped();
  if (!flat.length) return 'art';
  var poolLen = flat.length;
  var tries = 0;
  var q;
  var low;
  while (tries < 200) {
    tries++;
    q = String(flat[randBelow(poolLen)] || '').trim();
    if (!q) continue;
    if (q.length > 118) {
      q = q.slice(0, 115) + '…';
    }
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  return String(flat[randBelow(poolLen)] || 'art').trim();
}

/**
 * One random (theme, term, label) triple — same distribution as each mosaic attempt uses internally.
 * Exposed for GET /api/mosaic/random-term (browser fallback helpers).
 */
function randomMosaicContext() {
  var themeKey = randomThemeKey();
  return {
    themeKey: themeKey,
    term: randomTermForMosaic(themeKey),
    label: themeLabel(themeKey),
  };
}

/**
 * Mosaic: parallel fetches (one round of waiting, not three in series). Wikimedia is always
 * included — random museums alone often time out or return [] for odd terms, which felt like
 * “nothing ever loads”. If the parallel wave still yields nothing, try Europeana once same attempt.
 */
var MOSAIC_FETCH_TIMEOUT_MS = 12000;
/** Wikimedia + this many extra random direct fetchers per attempt. */
var MOSAIC_EXTRA_PARALLEL = 2;

function runMosaicFetcherWithTimeout(fn, term, n) {
  return new Promise(function(resolve) {
    var timer = setTimeout(function() { resolve([]); }, MOSAIC_FETCH_TIMEOUT_MS);
    fn(term, n)
      .then(function(r) {
        clearTimeout(timer);
        resolve(Array.isArray(r) ? r : []);
      })
      .catch(function() {
        clearTimeout(timer);
        resolve([]);
      });
  });
}

function rowHasImage(w) {
  return !!(w && (w.downloadUrl || w.thumbnailUrl));
}

/**
 * Pick any row that has an image URL and is not in the mosaic exclude set.
 * Important: we used to take only the first image row, then discard the whole attempt if it
 * matched exclude — so with 10 hits per API call we almost always threw away 9 usable rows
 * and the client dedup then looked like “one tile forever”.
 */
function firstNonExcludedWithImage(rows, excludeSet) {
  if (!Array.isArray(rows) || !rows.length) return null;
  var arr = rows.slice();
  mosaicShuffle(arr);
  var i, r;
  for (i = 0; i < arr.length; i++) {
    r = arr[i];
    if (!rowHasImage(r)) continue;
    if (workMatchesExclude(r, excludeSet)) continue;
    return r;
  }
  return null;
}

/** Keep n modest — large batches slow several museum APIs without helping random picks much. */
function mosaicRowsPerFetch() {
  return 12;
}

/**
 * @param {{ exclude?: Set<string> }} [opts]
 * @returns {object|null} work row with _theme, _themeLabel, _slideshowTerm, or null
 */
async function fetchRandomSlideshowWork(opts) {
  opts = opts || {};
  var excludeSet = opts.exclude instanceof Set ? opts.exclude : null;
  var maxAttempts = excludeSet && excludeSet.size ? 72 : 56;
  for (var attempt = 0; attempt < maxAttempts; attempt++) {
    var themeKey = randomThemeKey();
    var term = randomTermForMosaic(themeKey);
    var label = themeLabel(themeKey);
    var nRows = mosaicRowsPerFetch();
    var w = null;
    var usedFn = null;
    var fetchers = [s.fetchWikimedia];
    var sx;
    for (sx = 0; sx < MOSAIC_EXTRA_PARALLEL; sx++) {
      fetchers.push(pickMosaicFetcher());
    }
    var rowLists = await Promise.all(fetchers.map(function(fn) {
      return runMosaicFetcherWithTimeout(fn, term, nRows);
    }));
    var merged = [];
    var li;
    for (li = 0; li < rowLists.length; li++) {
      if (Array.isArray(rowLists[li]) && rowLists[li].length) {
        merged = merged.concat(rowLists[li]);
      }
    }
    w = firstNonExcludedWithImage(merged, excludeSet);
    if (w) {
      for (li = 0; li < fetchers.length; li++) {
        var arr = rowLists[li];
        if (!Array.isArray(arr)) continue;
        var rj;
        for (rj = 0; rj < arr.length; rj++) {
          if (arr[rj] === w) {
            usedFn = fetchers[li];
            break;
          }
        }
        if (usedFn) break;
      }
    }
    if (!w) {
      var euRows = await runMosaicFetcherWithTimeout(s.fetchEuropeana, term, nRows);
      var pickedEu = firstNonExcludedWithImage(euRows, excludeSet);
      if (pickedEu) {
        w = pickedEu;
        usedFn = s.fetchEuropeana;
      }
    }
    if (!w) continue;
    var out = Object.assign({}, w);
    out._theme = themeKey;
    out._themeLabel = label;
    out._slideshowTerm = term;
    if (usedFn && usedFn.name) out._slideshowFetcher = usedFn.name;
    return out;
  }
  return null;
}

function annotateWork(w, themeKey, term, label, fetcherName) {
  var o = Object.assign({}, w);
  o._theme = themeKey;
  o._themeLabel = label;
  o._slideshowTerm = term;
  if (fetcherName) o._slideshowFetcher = fetcherName;
  return o;
}

/** Per parallel slot wall time — lower = snappier batch; empty [] on slow museums (wave 2 or next client pump). */
var MOSAIC_BATCH_SOURCE_TIMEOUT_MS = 5600;

/**
 * @param {{ sr?: number, eu?: number }} [slotBumps] — mosaic batch only: jitter Wikimedia sr offset + Europeana start.
 */
function runSourceWithTimeout(fn, term, count, timeoutMs, slotBumps) {
  var cap = timeoutMs || MOSAIC_BATCH_SOURCE_TIMEOUT_MS;
  slotBumps = slotBumps || {};
  return new Promise(function(resolve) {
    var timer = setTimeout(function() { resolve([]); }, cap);
    var p;
    if (fn === s.fetchWikimedia) {
      p = fn(term, count, { mosaicSrOffsetBump: slotBumps.sr | 0, mosaicBatch: true });
    } else if (fn === s.fetchEuropeana) {
      p = fn(term, count, { euStartBump: slotBumps.eu | 0 });
    } else {
      p = fn(term, count);
    }
    p
      .then(function(r) {
        clearTimeout(timer);
        resolve(Array.isArray(r) ? r : []);
      })
      .catch(function() {
        clearTimeout(timer);
        resolve([]);
      });
  });
}

function fillWorksFromPool(pool, want, excludeSet, seenFp) {
  var works = [];
  var i;
  var w;
  var a;
  var b;
  mosaicShuffle(pool);
  for (i = 0; i < pool.length && works.length < want; i++) {
    w = pool[i];
    if (workMatchesExclude(w, excludeSet)) continue;
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    if (a) seenFp[a] = true;
    if (b) seenFp[b] = true;
    works.push(w);
  }
  return works;
}

/** Wikimedia + direct museums + Europeana — one list for mosaic batch diversity. */
function mosaicBatchAllFetchers() {
  return MOSAIC_FETCHERS_DIRECT.concat([s.fetchEuropeana]);
}

/**
 * Every wave **must** include Wikimedia + Europeana (fast aggregators). Random waves often omitted
 * them, so a whole batch was only slow museums timing out — unlike Discover, which always hits
 * responsive APIs.
 */
function pickShuffledBatchFetchers(maxCount) {
  var mandatory = [s.fetchWikimedia, s.fetchEuropeana];
  var rest = mosaicBatchAllFetchers().filter(function(f) {
    return f !== s.fetchWikimedia && f !== s.fetchEuropeana;
  });
  mosaicShuffle(rest);
  var out = [];
  var seen = new Set();
  function add(f) {
    if (!f || seen.has(f) || out.length >= maxCount) return;
    seen.add(f);
    out.push(f);
  }
  var mi;
  for (mi = 0; mi < mandatory.length; mi++) {
    add(mandatory[mi]);
  }
  var i;
  for (i = 0; i < rest.length && out.length < maxCount; i++) {
    add(rest[i]);
  }
  mosaicShuffle(out);
  return out;
}

/**
 * GET /api/mosaic/batch — one parallel wave across many distinct sources (Wikimedia, Europeana,
 * museums). Second shuffled wave only if the pool is still short after dedupe/exclude.
 */
async function fetchRandomSlideshowWorksBatch(opts) {
  opts = opts || {};
  var want = Number(opts.n);
  if (!Number.isFinite(want) || want < 1) want = 32;
  if (want > 64) want = 64;
  var excludeClient = opts.exclude instanceof Set && opts.exclude.size ? opts.exclude : null;
  var excludeEffective = mergeBatchExcludeWithServerRecent(excludeClient);

  var waveSize = Math.min(mosaicBatchAllFetchers().length, Math.min(18, Math.max(12, Math.ceil(want * 0.4))));
  var perCallN = Math.max(7, Math.min(14, Math.ceil(want / Math.max(6, waveSize * 0.45)) + 2));
  var rowCapPerFetcher = Math.max(5, Math.min(12, Math.ceil((want * 0.9) / Math.max(8, waveSize))));

  var pool = [];

  async function runWave(fetcherFns) {
    var usedTermLower = Object.create(null);
    var perFetcherRowCount = Object.create(null);
    var meta = [];
    var promises = [];
    var waveSr = randBelow(0x3fffffff);
    var waveEu = randBelow(0x3fffffff);
    var ix;
    var tk;
    var tm;
    var lb;
    var fn;
    for (ix = 0; ix < fetcherFns.length; ix++) {
      fn = fetcherFns[ix];
      tk = randomThemeKey();
      if (fn === s.fetchWikimedia || fn === s.fetchEuropeana) {
        tm = mosaicBatchSingleRandomTerm(usedTermLower);
      } else {
        tm = mosaicBatchRandomSearchString(usedTermLower);
      }
      lb = themeLabel(tk);
      meta.push({ themeKey: tk, term: tm, label: lb, fn: fn });
      var slotSr = (waveSr + ix * 9973 + randBelow(997)) % 8001;
      var slotEu = (waveEu + ix * 10007 + randBelow(503)) % 25001;
      var nAsk = perCallN;
      if (fn === s.fetchWikimedia || fn === s.fetchEuropeana) {
        nAsk = Math.min(28, perCallN + 10);
      }
      promises.push(runSourceWithTimeout(fn, tm, nAsk, MOSAIC_BATCH_SOURCE_TIMEOUT_MS, { sr: slotSr, eu: slotEu }));
    }
    var rowLists;
    try {
      rowLists = await Promise.all(promises);
    } catch (e) {
      rowLists = [];
    }
    var i;
    var j;
    var rows;
    var wm;
    var row;
    var fname;
    var batches = [];
    for (i = 0; i < rowLists.length; i++) {
      rows = rowLists[i];
      wm = meta[i];
      if (!Array.isArray(rows) || !rows.length) continue;
      mosaicShuffle(rows);
      batches.push({ wm: wm, rows: rows });
    }
    mosaicShuffle(batches);
    for (i = 0; i < batches.length; i++) {
      wm = batches[i].wm;
      rows = batches[i].rows;
      fn = wm.fn;
      fname = fn && fn.name ? fn.name : 'fetch';
      for (j = 0; j < rows.length; j++) {
        row = rows[j];
        if (!rowHasImage(row)) continue;
        var fc = perFetcherRowCount[fname] || 0;
        var cap = rowCapPerFetcher;
        if (fname === 'fetchWikimedia' || fname === 'fetchEuropeana') {
          cap = Math.min(22, rowCapPerFetcher + 10);
        }
        if (fc >= cap) continue;
        perFetcherRowCount[fname] = fc + 1;
        pool.push(annotateWork(row, wm.themeKey, wm.term, wm.label, fname));
      }
    }
  }

  var seenFp = Object.create(null);
  await runWave(pickShuffledBatchFetchers(waveSize));
  var works = fillWorksFromPool(pool, want, excludeEffective, seenFp);
  var minSecondWave = Math.max(18, Math.ceil(want * 0.88));
  if (works.length < want && works.length < minSecondWave) {
    await runWave(pickShuffledBatchFetchers(waveSize));
    var more = fillWorksFromPool(pool, want - works.length, excludeEffective, seenFp);
    var mi;
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  mosaicShuffle(works);
  recordMosaicBatchReturnedWorks(works);
  return works;
}

module.exports = {
  fetchRandomSlideshowWork,
  fetchRandomSlideshowWorksBatch,
  randomMosaicContext,
};
