'use strict';

const crypto = require('crypto');

/**
 * Mosaic-specific Wikimedia throttle.
 * The mosaic fires 3 parallel batches × up to 3 waves = up to 9 concurrent
 * fetchWikimedia calls, each making 2+ HTTP requests to commons.wikimedia.org.
 * That immediately triggers their rate limit ("You are making too many requests").
 * This semaphore caps concurrent mosaic Wikimedia calls at 2, with a 1s cooldown
 * between releases so we stay well under their rate limit.
 */
var _mosaicWikiSem = 0;
var MOSAIC_WIKI_MAX_CONCURRENT = 2;
function mosaicFetchWikimedia(term, n, opts) {
  if (_mosaicWikiSem >= MOSAIC_WIKI_MAX_CONCURRENT) {
    return Promise.resolve([]); // already at limit — skip this call
  }
  _mosaicWikiSem++;
  return s.fetchWikimedia(term, n, opts).finally(function() {
    setTimeout(function() { _mosaicWikiSem--; }, 1000);
  });
}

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
  s.fetchNationalGalleryUk, s.fetchTate, s.fetchHeidelberg, s.fetchMDS,
  // Previously absent — distinct Europeana region filters + additional sources
  s.fetchRijks, s.fetchDPLA, s.fetchNGA, s.fetchBSB,
  s.fetchRISD, s.fetchOpenverse, s.fetchHarvard, s.fetchDigitalNZ,
];

/**
 * Ordered museum roster for the fast-wave round-robin (34 sources).
 * AIC (fetchChicago, slot 27) and Met (fetchMet, slot 16) are placed ~11 positions
 * apart so consecutive parallel batches don't both land on them.
 * Previously-absent sources added: Rijks, DPLA, NGA, BSB, RISD, Openverse, Harvard,
 * InternetArchive — all routed through distinct Europeana region filters or their
 * own APIs, giving genuinely different cultural content.
 * Europeana-backed sources share api.europeana.eu (HOST_MAX_PARALLEL=4) so they
 * queue gracefully rather than flooding the endpoint.
 */
var MOSAIC_WAVE_MUSEUMS = [
  // Slots 0-5
  s.fetchCleveland, s.fetchWellcome, s.fetchRijks, s.fetchSmithsonian,
  s.fetchMIA, s.fetchDPLA,
  // Slots 6-11
  s.fetchWalters, s.fetchPolona, s.fetchFlickrCommons, s.fetchNGA,
  s.fetchFinna, s.fetchBHL,
  // Slots 12-17 — Met kept here
  s.fetchScienceHistory, s.fetchNypl, s.fetchRISD, s.fetchPrinceton,
  s.fetchMet, s.fetchVatican,
  // Slots 18-23
  s.fetchGetty, s.fetchYale, s.fetchOpenverse, s.fetchBSB,
  s.fetchBrooklyn, s.fetchHarvard,
  // Slots 24-29 — Chicago kept far from Met (slot 16 vs 28)
  s.fetchSMK, s.fetchMfa, s.fetchHistorypin, s.fetchChicago,
  s.fetchNationalGalleryUk, s.fetchTate,
  // Slots 30-35
  s.fetchBodleian, s.fetchBritishMuseumGetty, s.fetchHeidelberg, s.fetchInternetArchive,
  s.fetchDigitalNZ, s.fetchMDS,
];

/**
 * Global round-robin index shared across all concurrent batch requests so that
 * three parallel pump calls each get a DIFFERENT slice of the museum roster
 * rather than all independently sampling and landing on the same fast sources.
 */
var _mosaicMuseumRingIdx = 0;

/**
 * Return `n` distinct museums advancing the shared ring.  When the ring
 * completes a full revolution it is re-shuffled (keeps the broad ordering
 * constraint while varying the exact rotation each pass).
 */
function pickMuseumRingSlice(n) {
  var ring = MOSAIC_WAVE_MUSEUMS;
  var len = ring.length;
  var result = [];
  for (var i = 0; i < n; i++) {
    var idx = _mosaicMuseumRingIdx % len;
    _mosaicMuseumRingIdx++;
    // Full reshuffle on each complete revolution so order varies across sessions.
    if (_mosaicMuseumRingIdx % len === 0) {
      mosaicShuffle(ring);
    }
    result.push(ring[idx]);
  }
  return result;
}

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

/** Rolling server-side fingerprints — small so rows are not rejected when the client also sends exclude=. */
var MOSAIC_SERVER_RECENT_FP = [];
var MOSAIC_SERVER_RECENT_MAX = 220;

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
/**
 * Broad art terms for geographic Europeana sources (Rijks, DPLA, NGA, RISD etc.).
 * These archives return 0 for esoteric terms like 'sigil' or 'tarot' but respond
 * well to mainstream historical-art vocabulary.
 */
var MOSAIC_BROAD_ART_TERMS = [
  'painting','drawing','engraving','etching','miniature','manuscript','illuminated',
  'portrait','landscape','ornament','decoration','emblem','tapestry','fresco',
  'medieval','renaissance','baroque','rococo','gothic','classical','antique',
  'celestial','mythological','allegory','symbol','sacred','botanical','heraldry',
  'zodiac','astrology','devotional','ritual','ancient','icon','inscription',
  'astronomy','cosmology','geometry','alchemy','occult','mystical','esoteric',
];
function mosaicBatchBroadArtTerm(usedLower) {
  var tries = 0;
  while (tries < 50) {
    tries++;
    var q = MOSAIC_BROAD_ART_TERMS[randBelow(MOSAIC_BROAD_ART_TERMS.length)];
    var low = q.toLowerCase();
    if (!usedLower[low]) { usedLower[low] = true; return q; }
  }
  return MOSAIC_BROAD_ART_TERMS[randBelow(MOSAIC_BROAD_ART_TERMS.length)];
}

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
var MOSAIC_FETCH_TIMEOUT_MS = 8000;
/** Wikimedia + this many extra random direct fetchers per attempt. */
var MOSAIC_EXTRA_PARALLEL = 3;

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

/** Museum supplement — few slots; wall time must allow slow APIs to return rows. */
var MOSAIC_BATCH_SOURCE_TIMEOUT_MS = 5200;
/** First fast wave — keep short so the client gets JSON quickly; relaxed mosaic filters fill the pool faster. */
var MOSAIC_FAST_WAVE1_MS = 4200;
/** Second phase: two parallel fast waves when wave 1 did not fill `want`. */
var MOSAIC_FAST_WAVE_MORE_MS = 5500;
/** Only when fast + museum still produced zero usable rows. */
var MOSAIC_BATCH_RESCUE_TIMEOUT_MS = 5200;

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
      p = fn(term, count, { euStartBump: slotBumps.eu | 0, mosaicBatch: true });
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

/**
 * Three-tier per-source slot budget used in fillWorksFromPool.
 *
 * Tier 1 — high-volume fast-responding art museums (AIC, Met): respond to
 *   almost every term and historically take 40%+ of the grid.
 *   Cap: max(2, ceil(want/14)) → 2 slots in a 24-cell batch.
 *
 * Tier 2 — book/library-heavy sources (BHL, Heidelberg, Polona, Bodleian,
 *   InternetArchive): return mostly manuscript pages, book illustrations,
 *   and text scans. Beautiful individually but clustered en masse.
 *   Cap: max(1, ceil(want/18)) → 1–2 slots per 24-cell batch.
 *
 * Tier 3 — all other sources: default cap (want/5 ≈ 20%).
 *
 * Soft cap only: a second pass fills any remaining slots without it.
 */
function mosaicSrcTierCap(fetcherName, want) {
  // AIC/Met: cap at ~12% of batch so they can't solo-fill the grid when others fail.
  if (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet') {
    return Math.max(2, Math.ceil(want / 10));
  }
  // Book/library-heavy: one source shouldn't exceed ~10% of the grid.
  if (
    fetcherName === 'fetchBHL' || fetcherName === 'fetchHeidelberg' ||
    fetcherName === 'fetchPolona' || fetcherName === 'fetchBodleian' ||
    fetcherName === 'fetchInternetArchive'
  ) {
    return Math.max(2, Math.ceil(want / 10));
  }
  return Math.max(4, Math.ceil(want / 5));
}

function fillWorksFromPool(pool, want, excludeSet, seenFp) {
  var works = [];
  var i;
  var w;
  var a;
  var b;
  var srcCnt = Object.create(null);
  mosaicShuffle(pool);
  for (i = 0; i < pool.length && works.length < want; i++) {
    w = pool[i];
    if (workMatchesExclude(w, excludeSet)) continue;
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    var src = w._slideshowFetcher || 'unknown';
    if ((srcCnt[src] || 0) >= mosaicSrcTierCap(src, want)) continue;
    if (a) seenFp[a] = true;
    if (b) seenFp[b] = true;
    srcCnt[src] = (srcCnt[src] || 0) + 1;
    works.push(w);
  }
  /* Second pass: fill any slots still empty after the diversity cap.
   * Items accepted in pass 1 are already in seenFp and are skipped naturally;
   * items skipped only because of srcCap are still available here. */
  if (works.length < want) {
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
 * GET /api/mosaic/batch — one fast wave first (HTTP returns as soon as the pool hits an early minimum),
 * then two more fast waves only if needed; museums only if the fast path still has zero rows.
 * Client runs parallel batch fetches with smaller `n` so tiles keep arriving while requests overlap.
 */
async function fetchRandomSlideshowWorksBatch(opts) {
  opts = opts || {};
  var want = Number(opts.n);
  if (!Number.isFinite(want) || want < 1) want = 32;
  if (want > 64) want = 64;
  var excludeClient = opts.exclude instanceof Set && opts.exclude.size ? opts.exclude : null;
  var excludeEffective = mergeBatchExcludeWithServerRecent(excludeClient);

  // Wider first wave: one round-trip should fill the grid; client pumps again at ~0ms if short.
  var waveSize = Math.min(mosaicBatchAllFetchers().length, Math.min(24, Math.max(16, Math.ceil(want * 0.58))));
  var perCallN = Math.max(9, Math.min(18, Math.ceil(want / Math.max(6, waveSize * 0.4)) + 2));
  var rowCapPerFetcher = Math.max(5, Math.min(16, Math.ceil((want * 0.9) / Math.max(8, waveSize))));

  var pool = [];
  /**
   * Cross-wave pool cap: prevents any single museum source from flooding the
   * shared pool across multiple rescue waves (e.g. when Wikimedia times out and
   * AIC reliably returns results every time).  Wikimedia / Europeana are exempt —
   * they are intentionally used for bulk fill in fast waves.
   */
  var poolFetcherCnt = Object.create(null);
  /** Cross-wave pool caps — slightly above the assembly caps so the pool always has
   *  enough rows to fill the grid after diversity filtering. */
  var poolPerFetcherCap = Math.max(5, Math.ceil(want / 4));
  /** Pool caps — slightly above the assembly caps so diversity filtering in
   *  fillWorksFromPool still has items to pick from when some sources time out. */
  var poolHvMuseumCap = Math.max(3, Math.ceil(want / 7));
  var poolBookHeavyCap = Math.max(3, Math.ceil(want / 8));

  async function runWave(fetcherFns, timeoutOverrideMs) {
    var waveCap = timeoutOverrideMs != null && timeoutOverrideMs > 0 ? timeoutOverrideMs : MOSAIC_BATCH_SOURCE_TIMEOUT_MS;
    var fastOnly = fetcherFns.every(function(f) {
      return f === s.fetchWikimedia || f === s.fetchEuropeana;
    });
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
    // Europeana-backed sources use geographic/provider filters that make compound
    // esoteric terms return 0 results. Give them single terms like Wikimedia/Europeana.
    var europeanaBackedSources = new Set([
      s.fetchRijks, s.fetchDPLA, s.fetchNGA, s.fetchBSB,
      s.fetchRISD, s.fetchOpenverse, s.fetchHarvard, s.fetchDigitalNZ,
    ]);
    for (ix = 0; ix < fetcherFns.length; ix++) {
      fn = fetcherFns[ix];
      // Use the throttled wrapper for Wikimedia to avoid hitting their rate limit.
      var callFn = (fn === s.fetchWikimedia) ? mosaicFetchWikimedia : fn;
      tk = randomThemeKey();
      if (fn === s.fetchWikimedia || fn === s.fetchEuropeana) {
        // Fast aggregators: single esoteric term from the full theme catalog.
        tm = mosaicBatchSingleRandomTerm(usedTermLower);
      } else {
        // ALL museum/library sources — whether Europeana-backed or native API — return 0
        // for compound esoteric strings like "hermetic alchemical manuscript".
        // Single broad art terms (including on-theme words: alchemy, zodiac, celestial…)
        // unlock Cleveland, Walters, SMK, Tate, NYPL, Princeton, Finna, Getty, etc.
        tm = mosaicBatchBroadArtTerm(usedTermLower);
      }
      lb = themeLabel(tk);
      meta.push({ themeKey: tk, term: tm, label: lb, fn: fn });
      var slotSr = (waveSr + ix * 9973 + randBelow(997)) % 8001;
      var slotEu = (waveEu + ix * 10007 + randBelow(503)) % 25001;
      var nAsk = perCallN;
      if (fastOnly && (fn === s.fetchWikimedia || fn === s.fetchEuropeana)) {
        nAsk = Math.min(55, Math.max(want + 12, 32));
      } else if (fn === s.fetchWikimedia || fn === s.fetchEuropeana) {
        nAsk = Math.min(28, perCallN + 10);
      }
      promises.push(runSourceWithTimeout(callFn, tm, nAsk, waveCap, { sr: slotSr, eu: slotEu }));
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
    if (batches.length) {
      var _bsrc = batches.map(function(b) { return (b.wm.fn && b.wm.fn.name ? b.wm.fn.name : '?') + ':' + b.rows.length; });
      console.log('[wave] hits: ' + _bsrc.join(', '));
    }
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
        if (fastOnly && (fname === 'fetchWikimedia' || fname === 'fetchEuropeana')) {
          cap = Math.min(48, want + 12);
        } else if (fname === 'fetchWikimedia' || fname === 'fetchEuropeana') {
          cap = Math.min(22, rowCapPerFetcher + 10);
        }
        if (fc >= cap) continue;
        // Cross-wave pool cap — Wikimedia/Europeana exempt (fast-fill aggregators).
        // AIC/Met and book-heavy library sources get tighter caps.
        if (fname !== 'fetchWikimedia' && fname !== 'fetchEuropeana') {
          var pfc = poolFetcherCnt[fname] || 0;
          var effectivePoolCap;
          if (fname === 'fetchChicago' || fname === 'fetchMet') {
            effectivePoolCap = poolHvMuseumCap;
          } else if (
            fname === 'fetchBHL' || fname === 'fetchHeidelberg' ||
            fname === 'fetchPolona' || fname === 'fetchBodleian' ||
            fname === 'fetchInternetArchive'
          ) {
            effectivePoolCap = poolBookHeavyCap;
          } else {
            effectivePoolCap = poolPerFetcherCap;
          }
          if (pfc >= effectivePoolCap) continue;
          poolFetcherCnt[fname] = pfc + 1;
        }
        perFetcherRowCount[fname] = fc + 1;
        pool.push(annotateWork(row, wm.themeKey, wm.term, wm.label, fname));
      }
    }
  }

  var seenFp = Object.create(null);
  var more;
  var mi;
  /**
   * Eight slots: 1 Wikimedia + 1 Europeana + 6 museums from the global round-robin.
   * Concurrent batch requests advance the same ring index so they each get a
   * different slice — preventing the same fast sources (AIC, Met) from appearing
   * in every parallel batch on the same pump cycle.
   */
  function fastRingFresh() {
    var museums = pickMuseumRingSlice(6);
    var r = [s.fetchWikimedia, s.fetchEuropeana].concat(museums);
    mosaicShuffle(r);
    return r;
  }
  /**
   * Wave 1 alone — HTTP returns as soon as we have `earlyMin` unique works (client runs parallel pumps + smaller `n`).
   * Previously: await three waves (~same wall as one wave but ~11s cap) before any JSON → felt stuck.
   */
  await runWave(fastRingFresh(), MOSAIC_FAST_WAVE1_MS);
  var works = fillWorksFromPool(pool, want, excludeEffective, seenFp);
  /** Return as soon as anything is usable — client parallel-pumps; do not wait for a “full” mini-batch. */
  if (works.length >= 1) {
    mosaicShuffle(works);
    recordMosaicBatchReturnedWorks(works);
    var _d1 = Object.create(null);
    for (var _i1 = 0; _i1 < works.length; _i1++) { var _f1 = works[_i1]._slideshowFetcher || '?'; _d1[_f1] = (_d1[_f1] || 0) + 1; }
    console.log('[mosaic] n=' + want + ' got=' + works.length + ' ' + JSON.stringify(_d1));
    return works;
  }
  await Promise.all([
    runWave(fastRingFresh(), MOSAIC_FAST_WAVE_MORE_MS),
    runWave(fastRingFresh(), MOSAIC_FAST_WAVE_MORE_MS),
  ]);
  works = fillWorksFromPool(pool, want, excludeEffective, seenFp);

  /**
   * Do **not** block the HTTP response on slow museums when Commons/Europeana already returned rows.
   * Return a partial `works` array; the client pumps again immediately (nextMs=0) to fill the grid.
   */
  if (works.length === 0) {
    await runWave(pickShuffledBatchFetchers(Math.min(8, waveSize)), null);
    more = fillWorksFromPool(pool, want, excludeEffective, seenFp);
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  if (works.length === 0) {
    await runWave(pickShuffledBatchFetchers(Math.min(10, waveSize)), MOSAIC_BATCH_RESCUE_TIMEOUT_MS);
    more = fillWorksFromPool(pool, want - works.length, excludeEffective, seenFp);
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  mosaicShuffle(works);
  recordMosaicBatchReturnedWorks(works);
  var _dist = Object.create(null);
  for (var _di = 0; _di < works.length; _di++) {
    var _df = works[_di]._slideshowFetcher || '?';
    _dist[_df] = (_dist[_df] || 0) + 1;
  }
  console.log('[mosaic] n=' + want + ' got=' + works.length + ' ' + JSON.stringify(_dist));
  return works;
}

module.exports = {
  fetchRandomSlideshowWork,
  fetchRandomSlideshowWorksBatch,
  randomMosaicContext,
};
