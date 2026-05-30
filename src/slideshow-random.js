'use strict';

const crypto = require('crypto');

/**
 * Mosaic-specific Wikimedia throttle.
 * The mosaic fires 3 parallel batches × up to 3 waves = up to 9 concurrent
 * fetchWikimedia calls, each making 2+ HTTP requests to commons.wikimedia.org.
 * That immediately triggers their rate limit ("You are making too many requests").
 * This semaphore caps concurrent mosaic Wikimedia calls at 3, with a 600ms cooldown
 * between releases so we stay well under their rate limit.
 */
var _mosaicWikiSem = 0;
var MOSAIC_WIKI_MAX_CONCURRENT = 3;
function mosaicFetchWikimedia(term, n, opts) {
  function runOnce() {
    _mosaicWikiSem++;
    return s.fetchWikimedia(term, n, opts).finally(function() {
      setTimeout(function() { _mosaicWikiSem--; }, 600);
    });
  }
  if (_mosaicWikiSem >= MOSAIC_WIKI_MAX_CONCURRENT) {
    return new Promise(function(resolve) {
      setTimeout(function() {
        if (_mosaicWikiSem >= MOSAIC_WIKI_MAX_CONCURRENT) {
          resolve([]);
          return;
        }
        runOnce().then(resolve);
      }, 150);
    });
  }
  return runOnce();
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
  s.fetchNationalGalleryUk, s.fetchTate, s.fetchMDS,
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
  // Slots 0-5 — Wellcome after faster visual museums (was slot 1; seminar PDFs dominated first paint)
  s.fetchCleveland, s.fetchRijks, s.fetchSmithsonian, s.fetchWellcome,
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
  // Slots 30-34
  s.fetchBodleian, s.fetchBritishMuseumGetty, s.fetchInternetArchive,
  s.fetchDigitalNZ, s.fetchMDS,
];

/**
 * Global round-robin index shared across all concurrent batch requests so that
 * three parallel pump calls each get a DIFFERENT slice of the museum roster
 * rather than all independently sampling and landing on the same fast sources.
 */
var _mosaicMuseumRingIdx = 0;

/**
 * Return `n` museums — copy ring, sort by ascending global hit count (underrepresented first),
 * then rotate by shared index so parallel batch requests still land on different slices.
 */
function pickMuseumRingSlice(n, maxBookHeavy) {
  if (maxBookHeavy == null) maxBookHeavy = 2;
  var ring = MOSAIC_WAVE_MUSEUMS.slice();
  ring.sort(function(a, b) {
    var na = a && a.name ? a.name : '';
    var nb = b && b.name ? b.name : '';
    var ca = mosaicFetcherRingSortKey(na);
    var cb = mosaicFetcherRingSortKey(nb);
    if (ca !== cb) return ca - cb;
    return randBelow(3) - 1;
  });
  var len = ring.length;
  var result = [];
  var bookHeavyCount = 0;
  var rot = randBelow(Math.max(1, len));
  var scan = 0;
  var maxScan = Math.max(n * 4, len * 2);
  while (result.length < n && scan < maxScan) {
    var idx = (rot + _mosaicMuseumRingIdx + scan) % len;
    scan++;
    var fn = ring[idx];
    var nm = fn && fn.name ? fn.name : '';
    if (mosaicFetcherIsBookHeavy(nm) && bookHeavyCount >= maxBookHeavy) continue;
    if (mosaicFetcherIsBookHeavy(nm)) bookHeavyCount++;
    result.push(fn);
  }
  for (; result.length < n; scan++) {
    var idx2 = (rot + _mosaicMuseumRingIdx + scan) % len;
    result.push(ring[idx2]);
  }
  _mosaicMuseumRingIdx += n;
  if (_mosaicMuseumRingIdx % len === 0) {
    mosaicShuffle(MOSAIC_WAVE_MUSEUMS);
  }
  /* Bootstrap credit: prevent zero-count sources from monopolising the ring front.
   * A newly-selected museum that has never produced a surviving row gets count=1 so it
   * doesn't sort to position 0 on every subsequent call. Real counts accumulate normally. */
  var ri;
  for (ri = 0; ri < result.length; ri++) {
    var rnm = result[ri] && result[ri].name ? result[ri].name : '';
    if (rnm && !_mosaicFetcherCounts[rnm]) _mosaicFetcherCounts[rnm] = 1;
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
  var sk = mosaicSourceUrlExcludeKey(w);
  if (sk && excludeSet.has(sk)) return true;
  var seriesK = mosaicTitleSeriesKey(w);
  if (seriesK && excludeSet.has(seriesK)) return true;
  return false;
}

/** Rolling server-side fingerprints — small so rows are not rejected when the client also sends exclude=. */
var MOSAIC_SERVER_RECENT_FP = [];
var MOSAIC_SERVER_RECENT_MAX = 220;

/** Short window of recently *returned* works — merged even on fresh=1 so Clears don't re-serve the same URLs. */
var MOSAIC_STICKY_RECENT = [];
var MOSAIC_STICKY_RECENT_MAX = 100;

/** Warm pool of annotated works — drained first on batch requests for sub-ms first tiles. */
var MOSAIC_WARM_POOL = [];
var MOSAIC_WARM_MAX = 140;
var MOSAIC_WARM_MAX_AGE_MS = 3 * 60 * 1000;
var MOSAIC_WARM_REFILLING = false;
/** In-flight coalesce: same (fetcher, term, slot) within TTL shares one promise. */
var MOSAIC_INFLIGHT = Object.create(null);

/** Cross-request term dedup so parallel mosaic streams (slot 0–2) rarely repeat queries. */
var MOSAIC_GLOBAL_USED_TERMS = Object.create(null);
var MOSAIC_GLOBAL_USED_TERM_TTL_MS = 90000;

function mosaicGlobalUsedTermsPrune() {
  var now = Date.now();
  var k;
  for (k in MOSAIC_GLOBAL_USED_TERMS) {
    if (MOSAIC_GLOBAL_USED_TERMS[k] < now) delete MOSAIC_GLOBAL_USED_TERMS[k];
  }
}

function mosaicGlobalUsedTermsClear() {
  MOSAIC_GLOBAL_USED_TERMS = Object.create(null);
}

function mosaicGlobalUsedTermsSeedInto(batchUsed) {
  var k;
  for (k in MOSAIC_GLOBAL_USED_TERMS) {
    batchUsed[k] = true;
  }
}

function mosaicGlobalUsedTermsSyncFrom(batchUsed) {
  var expiry = Date.now() + MOSAIC_GLOBAL_USED_TERM_TTL_MS;
  var k;
  for (k in batchUsed) {
    MOSAIC_GLOBAL_USED_TERMS[k] = expiry;
  }
}

function mosaicInflightClearAll() {
  MOSAIC_INFLIGHT = Object.create(null);
}

function mosaicInflightKey(fn, term, clientSlot) {
  var nm = fn && fn.name ? fn.name : 'fn';
  var sl = clientSlot == null ? 0 : Math.max(0, Math.min(2, clientSlot | 0));
  return nm + '|' + String(term || '').slice(0, 160) + '|s' + String(sl);
}

function getOrRunMosaicInflight(key, factory) {
  var existing = MOSAIC_INFLIGHT[key];
  if (existing) return existing;
  var p = factory().finally(function() {
    setTimeout(function() {
      if (MOSAIC_INFLIGHT[key] === p) delete MOSAIC_INFLIGHT[key];
    }, 14000);
  });
  MOSAIC_INFLIGHT[key] = p;
  return p;
}

function mosaicThemeAnchorToken(themeKey) {
  var raw = String(themeKey || '').replace(/_/g, ' ').trim();
  if (!raw) return 'art';
  return raw.split(/\s+/)[0];
}

function themeKeyLooksManuscriptHeavy(themeKey) {
  return /(manuscript|codex|haggadah|psalter|breviary|scroll|grimoire|parchment|vellum|inscription|palimpsest|missal|antiphonary|folio|book_of_hours)/i.test(
    String(themeKey || '')
  );
}

function mosaicVisualTermsFromPool(pool) {
  if (!pool || !pool.length) return [];
  var vis = [];
  var i;
  for (i = 0; i < pool.length; i++) {
    if (!mosaicTermLooksDocumentary(pool[i])) vis.push(pool[i]);
  }
  return vis;
}

function poolDistinctFetcherCount(pl) {
  if (!pl || !pl.length) return 0;
  var seen = Object.create(null);
  var i;
  var f;
  for (i = 0; i < pl.length; i++) {
    f = pl[i]._slideshowFetcher || '?';
    seen[f] = true;
  }
  return Object.keys(seen).length;
}

function poolMuseumFetcherCount(pl) {
  if (!pl || !pl.length) return 0;
  var seen = Object.create(null);
  var i;
  var f;
  var n = 0;
  for (i = 0; i < pl.length; i++) {
    f = pl[i]._slideshowFetcher || '';
    if (f === 'fetchWikimedia' || f === 'fetchEuropeana') continue;
    if (!seen[f]) {
      seen[f] = true;
      n++;
    }
  }
  return n;
}

function mosaicWarmDrain(want, excludeSet, seenFp, outWorks, visualOnly) {
  mosaicShuffle(MOSAIC_WARM_POOL);
  var i;
  var w;
  var a;
  var b;
  var now = Date.now();
  for (i = MOSAIC_WARM_POOL.length - 1; i >= 0 && outWorks.length < want; i--) {
    w = MOSAIC_WARM_POOL[i];
    if (visualOnly && mosaicRowLikelyNonVisual(w)) continue;
    if (w._warmAt && now - w._warmAt > MOSAIC_WARM_MAX_AGE_MS) {
      MOSAIC_WARM_POOL.splice(i, 1);
      continue;
    }
    if (workMatchesExclude(w, excludeSet)) continue;
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    if (!rowHasImage(w)) continue;
    MOSAIC_WARM_POOL.splice(i, 1);
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    outWorks.push(w);
  }
}

var MOSAIC_BOOK_HEAVY_FETCHERS = {
  fetchBHL: true,
  fetchHeidelberg: true,
  fetchPolona: true,
  fetchBodleian: true,
  fetchInternetArchive: true,
  fetchWellcome: true,
};

function mosaicFetcherIsBookHeavy(fetcherName) {
  return !!(fetcherName && MOSAIC_BOOK_HEAVY_FETCHERS[fetcherName]);
}

var MOSAIC_DOCUMENTARY_TERM_RE =
  /(manuscript|folio|codex|parchment|vellum|palimpsest|missal|breviary|psalter|haggadah|notarial|ledger|antiphonary|book of hours|illuminated manuscript|inscription|calligraphy|scribal|handwriting|grimoire|scroll|text page|medieval text|codicolog|charter|diploma)/i;

var MOSAIC_TEXT_PAGE_TITLE_RE =
  /(manuscript folio|manuscript page|illuminated manuscript|parchment|vellum|palimpsest|codex|missal|breviary|psalter|haggadah|notarial|ledger|account book|folio [0-9]{1,4}|f\. ?[0-9]{1,4}[rv]?|fol\. ?[0-9]{1,4}[rv]?|leaf [0-9]{1,4}|verso|recto|antiphonary|gradual \(manuscript|book of hours|calligraphy|handwriting|scribal|text page|writing sample|charter|diploma|grimoire|scroll fragment|Cod\. Pal\.|MS\. ?[A-Z][a-z]|Handschrift|Blatt [0-9])/i;

function mosaicTermLooksDocumentary(term) {
  return MOSAIC_DOCUMENTARY_TERM_RE.test(String(term || ''));
}

var MOSAIC_DOCUMENT_SCAN_TITLE_RE =
  /(witness seminar|arts and health|list of participants|participants'? statements|participants statements|programme|program of|typewritten|proceedings|bulletin|newsletter|annual report|conference papers|transcript of)/i;

function mosaicRowLikelyTextPage(w) {
  if (!w) return false;
  var blob = ((w.title || '') + ' ' + (w.description || '')).toLowerCase();
  return MOSAIC_TEXT_PAGE_TITLE_RE.test(blob);
}

/** Modern archive text/PDF scans (Wellcome seminars, participant lists) — not medieval folios. */
function mosaicRowLikelyDocumentScan(w) {
  if (!w) return false;
  var blob = ((w.title || '') + ' ' + (w.description || '')).toLowerCase();
  if (MOSAIC_DOCUMENT_SCAN_TITLE_RE.test(blob)) return true;
  if (/wellcome collection/i.test(String(w.source || '')) && /\b(seminar|programme|participants|statements)\b/i.test(blob)) {
    return true;
  }
  return false;
}

function mosaicRowLikelyNonVisual(w) {
  return mosaicRowLikelyTextPage(w) || mosaicRowLikelyDocumentScan(w);
}

/** Collapse same-event tiles (e.g. seminar cover + programme + participant list). */
function mosaicTitleSeriesKey(w) {
  if (!w) return '';
  var t = String(w.title || '').trim();
  if (!t) return '';
  var low = t.toLowerCase();
  var seriesHint =
    /witness seminar|seminar.*participants|participants'? statements|list of participants|programme|program\b.*seminar/i.test(
      low
    );
  var base = t;
  var colon = t.indexOf(':');
  var comma = t.indexOf(',');
  if (colon >= 12) base = t.slice(0, colon);
  else if (comma >= 12) base = t.slice(0, comma);
  base = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (base.length < 10) return '';
  if (!seriesHint && base.length < 24) return '';
  return 'series:' + base.slice(0, 72);
}

function mosaicStickyRecentPush(fp) {
  if (!fp) return;
  MOSAIC_STICKY_RECENT.push(fp);
  while (MOSAIC_STICKY_RECENT.length > MOSAIC_STICKY_RECENT_MAX) {
    MOSAIC_STICKY_RECENT.shift();
  }
}

function mosaicSourceUrlExcludeKey(w) {
  if (!w || !w.sourceUrl) return '';
  try {
    var g = String(w.sourceUrl).split('?')[0].toLowerCase();
    if (g && /^https?:\/\//.test(g)) return 's:' + g.slice(0, 260);
  } catch (e) {}
  return '';
}

/** Drop warm-pool rows that would repeat sticky results or document-heavy fetchers after Clear. */
function mosaicWarmPurgeForFresh() {
  var stickySet = new Set(MOSAIC_STICKY_RECENT);
  var i;
  var w;
  var fnm;
  var sk;
  for (i = MOSAIC_WARM_POOL.length - 1; i >= 0; i--) {
    w = MOSAIC_WARM_POOL[i];
    fnm = w && w._slideshowFetcher ? w._slideshowFetcher : '';
    if (mosaicFetcherIsBookHeavy(fnm)) {
      MOSAIC_WARM_POOL.splice(i, 1);
      continue;
    }
    sk = mosaicSourceUrlExcludeKey(w);
    if (sk && stickySet.has(sk)) MOSAIC_WARM_POOL.splice(i, 1);
  }
}

/** Document scans: always skip in mosaic. Folios: ~80% skip when pool healthy; ~100% on fresh. */
function mosaicShouldSkipTextPageRow(w, poolLen, want, strictFresh) {
  if (mosaicRowLikelyDocumentScan(w)) return true;
  if (!mosaicRowLikelyTextPage(w)) return false;
  if (strictFresh) return true;
  if (poolLen < Math.max(1, Math.floor(want / 2))) return false;
  return randBelow(10) < 8;
}

function mosaicSurplusToWarmPool(pool, seenFp, maxPush, skipBookHeavy) {
  var pushed = 0;
  var i;
  var w;
  var a;
  var b;
  var fnm;
  for (i = 0; i < pool.length && MOSAIC_WARM_POOL.length < MOSAIC_WARM_MAX && pushed < maxPush; i++) {
    w = pool[i];
    if (skipBookHeavy) {
      fnm = w._slideshowFetcher || '';
      if (mosaicFetcherIsBookHeavy(fnm) || mosaicRowLikelyNonVisual(w)) continue;
    }
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    if (!rowHasImage(w)) continue;
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    w._warmAt = Date.now();
    MOSAIC_WARM_POOL.push(w);
    pushed++;
  }
}

function scheduleWarmPoolRefill() {
  if (MOSAIC_WARM_REFILLING) return;
  if (MOSAIC_WARM_POOL.length >= MOSAIC_WARM_MAX * 0.55) return;
  MOSAIC_WARM_REFILLING = true;
  var run = function() {
    MOSAIC_WARM_REFILLING = false;
    refillMosaicWarmPoolBackground().catch(function() {});
  };
  if (typeof setImmediate === 'function') setImmediate(run);
  else setTimeout(run, 0);
}

async function refillMosaicWarmPoolBackground() {
  if (MOSAIC_WARM_POOL.length >= MOSAIC_WARM_MAX * 0.75) return;
  try {
    var chunk = await fetchRandomSlideshowWorksBatch({
      n: 28,
      exclude: new Set(),
      fresh: false,
      slot: randBelow(3),
      _warmRefill: true,
    });
    var ci;
    if (chunk && chunk.length) {
      for (ci = 0; ci < chunk.length && MOSAIC_WARM_POOL.length < MOSAIC_WARM_MAX; ci++) {
        MOSAIC_WARM_POOL.push(chunk[ci]);
      }
    }
  } catch (e) {
    /* ignore */
  }
}

function mergeBatchExcludeWithServerRecent(clientSet, fresh) {
  var merged = new Set();
  if (clientSet && clientSet.size) {
    clientSet.forEach(function(x) {
      merged.add(x);
    });
  }
  var i;
  for (i = 0; i < MOSAIC_STICKY_RECENT.length; i++) {
    merged.add(MOSAIC_STICKY_RECENT[i]);
  }
  if (!fresh) {
    for (i = 0; i < MOSAIC_SERVER_RECENT_FP.length; i++) {
      merged.add(MOSAIC_SERVER_RECENT_FP[i]);
    }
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

/** Rolling counts per fetcher name — bias museum ring toward underrepresented sources. */
var _mosaicFetcherCounts = Object.create(null);

/** Sort key for museum ring — penalise fast high-volume museums so they don't front every slice. */
function mosaicFetcherRingSortKey(fetcherName) {
  var c = _mosaicFetcherCounts[fetcherName] || 0;
  if (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet') return c + 10;
  return c;
}

/** Max SSE `work` events per fetcher per batch (stricter than pool caps — streaming bypasses fillWorksFromPool). */
function mosaicStreamCapForFetcher(fetcherName, want) {
  if (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet') {
    return Math.max(2, Math.ceil(want / 10));
  }
  if (fetcherName === 'fetchWikimedia' || fetcherName === 'fetchEuropeana') {
    return Math.max(6, Math.ceil(want / 2));
  }
  if (MOSAIC_BOOK_HEAVY_FETCHERS[fetcherName]) {
    return Math.max(2, Math.ceil(want / 10));
  }
  return Math.max(3, Math.ceil(want / 5));
}

function mosaicTryStreamWork(w, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want) {
  if (!streamWorkCb || !w) return false;
  if (mosaicRowLikelyNonVisual(w)) return false;
  var fname = w._slideshowFetcher || '?';
  var sc = streamPerFetcherCnt[fname] || 0;
  if (sc >= mosaicStreamCapForFetcher(fname, want)) return false;
  var a = s.imageUrlFingerprint(w.downloadUrl || '');
  var b = s.imageUrlFingerprint(w.thumbnailUrl || '');
  var k = a || b;
  if (k && seenStreamFp[k]) return false;
  if (k) seenStreamFp[k] = true;
  streamPerFetcherCnt[fname] = sc + 1;
  try {
    streamWorkCb(w);
  } catch (eSt) {}
  return true;
}

function recordMosaicBatchReturnedWorks(works) {
  if (!works || !works.length) return;
  var i;
  var w;
  var a;
  var b;
  var sk;
  var seriesK;
  for (i = 0; i < works.length; i++) {
    w = works[i];
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if (a) {
      mosaicServerRecentPush(a);
      mosaicStickyRecentPush(a);
    }
    if (b && b !== a) {
      mosaicServerRecentPush(b);
      mosaicStickyRecentPush(b);
    }
    sk = mosaicSourceUrlExcludeKey(w);
    if (sk) mosaicStickyRecentPush(sk);
    seriesK = mosaicTitleSeriesKey(w);
    if (seriesK) mosaicStickyRecentPush(seriesK);
    var fnm = w._slideshowFetcher || '?';
    _mosaicFetcherCounts[fnm] = (_mosaicFetcherCounts[fnm] || 0) + 1;
  }
}

var THEME_KEYS = Object.keys(THEMES);
var MOSAIC_THEME_COUNT = THEME_KEYS.length;

/** Shuffled deck — pop without replacement so Clears cycle themes more evenly. */
var _mosaicThemeDeck = [];

/** Recently used theme keys (global deck path only). */
var _mosaicRecentThemeKeys = [];
var MOSAIC_RECENT_THEME_MAX = 48;

/** Per-browser marathon sessions (`themeSession` query param). */
var MOSAIC_THEME_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
var MOSAIC_THEME_SESSIONS = new Map();
var _mosaicThemeSessionChains = Object.create(null);

function mosaicRecentThemePush(themeKey) {
  if (!themeKey) return;
  var i = _mosaicRecentThemeKeys.indexOf(themeKey);
  if (i >= 0) _mosaicRecentThemeKeys.splice(i, 1);
  _mosaicRecentThemeKeys.push(themeKey);
  while (_mosaicRecentThemeKeys.length > MOSAIC_RECENT_THEME_MAX) {
    _mosaicRecentThemeKeys.shift();
  }
}

function mosaicRandomThemeKeyExcludingRecent() {
  var tries = 0;
  var recentSet = new Set(_mosaicRecentThemeKeys);
  while (tries < 80) {
    tries++;
    var k = randomThemeKey();
    if (!recentSet.has(k)) return k;
  }
  return randomThemeKey();
}

function mosaicThemeDeckRefill() {
  _mosaicThemeDeck = mosaicShuffle(THEME_KEYS.slice());
  if (_mosaicRecentThemeKeys.length) {
    var recentSet = new Set(_mosaicRecentThemeKeys);
    var early = [];
    var late = [];
    var di;
    for (di = 0; di < _mosaicThemeDeck.length; di++) {
      var dk = _mosaicThemeDeck[di];
      if (recentSet.has(dk)) late.push(dk);
      else early.push(dk);
    }
    _mosaicThemeDeck = early.concat(late);
  }
}

function mosaicThemeDeckPop(count) {
  var n = Math.max(0, count | 0);
  var out = [];
  while (out.length < n) {
    if (!_mosaicThemeDeck.length) mosaicThemeDeckRefill();
    var key;
    if (randBelow(100) < 15) {
      key = mosaicRandomThemeKeyExcludingRecent();
      var ri = _mosaicThemeDeck.lastIndexOf(key);
      if (ri >= 0) _mosaicThemeDeck.splice(ri, 1);
    } else {
      key = _mosaicThemeDeck.pop();
    }
    out.push(key);
    mosaicRecentThemePush(key);
  }
  return out;
}

function mosaicThemeSessionPrune() {
  var now = Date.now();
  MOSAIC_THEME_SESSIONS.forEach(function(rec, id) {
    if (now - rec.touchedAt > MOSAIC_THEME_SESSION_TTL_MS) {
      MOSAIC_THEME_SESSIONS.delete(id);
      delete _mosaicThemeSessionChains[id];
    }
  });
}

function mosaicThemeSessionEnsure(id) {
  mosaicThemeSessionPrune();
  var sid = String(id || '').slice(0, 128);
  if (!sid) return null;
  var rec = MOSAIC_THEME_SESSIONS.get(sid);
  if (!rec) {
    rec = {
      queue: mosaicShuffle(THEME_KEYS.slice()),
      lap: 1,
      touchedAt: Date.now(),
    };
    MOSAIC_THEME_SESSIONS.set(sid, rec);
  } else {
    rec.touchedAt = Date.now();
  }
  return rec;
}

function mosaicThemeSessionTakeUnlocked(id, count) {
  var n = Math.max(0, count | 0);
  var out = [];
  if (!n) return out;
  var rec = mosaicThemeSessionEnsure(id);
  if (!rec) return mosaicThemeDeckPop(n);
  while (out.length < n) {
    if (!rec.queue.length) {
      rec.queue = mosaicShuffle(THEME_KEYS.slice());
      rec.lap = (rec.lap || 1) + 1;
    }
    out.push(rec.queue.pop());
  }
  rec.touchedAt = Date.now();
  return out;
}

function mosaicThemeSessionTake(id, count) {
  var sid = String(id || '').slice(0, 128);
  if (!sid) return Promise.resolve(mosaicThemeDeckPop(count));
  var prev = _mosaicThemeSessionChains[sid] || Promise.resolve();
  var chain = prev.then(function() {
    return mosaicThemeSessionTakeUnlocked(sid, count);
  });
  _mosaicThemeSessionChains[sid] = chain.then(
    function() {},
    function() {}
  );
  return chain;
}

function mosaicThemeSessionStatus(id) {
  var total = MOSAIC_THEME_COUNT;
  var sid = String(id || '').slice(0, 128);
  if (!sid) {
    return { themesRemaining: total, themesInLap: total, lap: 1 };
  }
  var rec = MOSAIC_THEME_SESSIONS.get(sid);
  if (!rec) {
    return { themesRemaining: total, themesInLap: total, lap: 1 };
  }
  return {
    themesRemaining: rec.queue.length,
    themesInLap: total,
    lap: rec.lap || 1,
  };
}

function mosaicPickWaveThemes(count, themeSession) {
  if (themeSession) return mosaicThemeSessionTake(themeSession, count);
  return Promise.resolve(mosaicThemeDeckPop(count));
}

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
function mosaicCatalogPickIndex(poolLen) {
  if (poolLen <= 1) return 0;
  return (randBelow(poolLen) + randBelow(poolLen)) % poolLen;
}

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
    a = flat[mosaicCatalogPickIndex(poolLen)];
    if (randBelow(10) < 7) {
      b = flat[mosaicCatalogPickIndex(poolLen)];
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
  q = String(flat[mosaicCatalogPickIndex(poolLen)] || 'art').trim();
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
var MOSAIC_BROAD_VISUAL_TERMS = [
  'painting','drawing','engraving','etching','portrait','landscape','ornament',
  'decoration','emblem','tapestry','fresco','sculpture','miniature painting',
  'medieval','renaissance','baroque','rococo','gothic','classical','antique',
  'celestial','mythological','allegory','symbol','sacred','botanical','heraldry',
  'zodiac','astrology','devotional','ritual','ancient','icon',
  'astronomy','cosmology','geometry','alchemy','occult','mystical','esoteric',
];
var MOSAIC_BROAD_DOCUMENTARY_TERMS = [
  'manuscript','illuminated','inscription','miniature',
];

function mosaicBatchBroadArtTerm(usedLower, visualOnly) {
  var tries = 0;
  var pool;
  var q;
  var low;
  while (tries < 50) {
    tries++;
    var useDoc = !visualOnly && randBelow(100) < 5;
    pool = useDoc ? MOSAIC_BROAD_DOCUMENTARY_TERMS : MOSAIC_BROAD_VISUAL_TERMS;
    q = pool[randBelow(pool.length)];
    if (useDoc && (q === 'manuscript' || q === 'illuminated')) {
      if (randBelow(10) < 6) q = q + ' illustration';
    }
    low = String(q || '').toLowerCase();
    if (!usedLower[low]) {
      usedLower[low] = true;
      return q;
    }
  }
  q = MOSAIC_BROAD_VISUAL_TERMS[randBelow(MOSAIC_BROAD_VISUAL_TERMS.length)];
  low = String(q || '').toLowerCase();
  if (!usedLower[low]) usedLower[low] = true;
  return q;
}

function mosaicBatchSingleRandomTerm(usedLower, visualOnly) {
  var flat = getAllExpandedSearchTermsDeduped();
  if (!flat.length) return 'art';
  var poolLen = flat.length;
  var tries = 0;
  var q;
  var low;
  var preferVisual = true;
  while (tries < 200) {
    tries++;
    if (!visualOnly && tries > 30) preferVisual = false;
    q = String(flat[randBelow(poolLen)] || '').trim();
    if (!q) continue;
    if (preferVisual && mosaicTermLooksDocumentary(q)) continue;
    if (q.length > 118) {
      q = q.slice(0, 115) + '…';
    }
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  if (visualOnly) {
    return mosaicBatchBroadArtTerm(usedLower, true);
  }
  return String(flat[randBelow(poolLen)] || 'art').trim();
}

function mosaicBatchTermForTheme(themeKey, usedLower, visualOnly) {
  var pool = mosaicTermPoolForTheme(themeKey);
  var src = pool;
  if (visualOnly) {
    var vis = mosaicVisualTermsFromPool(pool);
    if (vis.length >= 4) src = vis;
  }
  var tries = 0;
  var q;
  var low;
  while (tries < 28) {
    tries++;
    q = String(pickRandom(src) || '').trim();
    if (!q) continue;
    if (visualOnly && mosaicTermLooksDocumentary(q)) continue;
    if (q.length > 118) {
      q = q.slice(0, 115) + '…';
    }
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  return mosaicBatchSingleRandomTerm(usedLower, visualOnly);
}

/** Theme-scoped term for any fetcher; manuscript-heavy themes → broad visual only. */
function mosaicBatchTermForSlot(themeKey, usedLower, isFresh) {
  if (themeKeyLooksManuscriptHeavy(themeKey)) {
    return mosaicBatchBroadArtTerm(usedLower, true);
  }
  return mosaicBatchTermForTheme(themeKey, usedLower, isFresh);
}

/**
 * Mosaic wave term: all fetchers use full-catalog random (often dual-term).
 * `themeKey` still drives _theme / _themeLabel on rows via the wave theme pick.
 */
function mosaicPickBatchTerm(fn, themeKey, usedLower) {
  return mosaicBatchRandomSearchString(usedLower);
}

function mosaicMaxTilesPerTheme(want, marathon) {
  if (marathon) return 1;
  return Math.max(2, Math.ceil(want / 6));
}

function mosaicDistinctThemeCount(pool, works) {
  var seen = Object.create(null);
  var i;
  var w;
  if (pool && pool.length) {
    for (i = 0; i < pool.length; i++) {
      w = pool[i];
      if (w && w._theme) seen[w._theme] = true;
    }
  }
  if (works && works.length) {
    for (i = 0; i < works.length; i++) {
      w = works[i];
      if (w && w._theme) seen[w._theme] = true;
    }
  }
  return Object.keys(seen).length;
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
var MOSAIC_AGG_WAVE_MS = 2000;
var MOSAIC_AGG_WAVE_FRESH_MS = 1800;
var MOSAIC_MUSEUM_WAVE_MS = 2400;
var MOSAIC_MUSEUM_WAVE_FRESH_MS = 2200;
/** Second phase: two parallel fast waves when wave 1 did not fill `want`. */
var MOSAIC_FAST_WAVE_MORE_MS = 5500;

/** Early wave abort — looser gates for faster first tiles (see mosaic load speed plan). */
function mosaicWaveShouldAbort(pool, want, fetcherCount) {
  var themeMin = Math.min(6, fetcherCount);
  return (
    pool.length >= Math.min(want, 8) &&
    mosaicDistinctThemeCount(pool, null) >= themeMin &&
    poolDistinctFetcherCount(pool) >= 4 &&
    poolMuseumFetcherCount(pool) >= 2
  );
}

function mosaicStreamFilledWorks(rows, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want) {
  if (!streamWorkCb || !rows || !rows.length) return;
  var ordered = mosaicInterleaveWorksByFetcher(rows.slice());
  var i;
  for (i = 0; i < ordered.length; i++) {
    mosaicTryStreamWork(ordered[i], streamWorkCb, seenStreamFp, streamPerFetcherCnt, want);
  }
}
/** Only when fast + museum still produced zero usable rows. */
var MOSAIC_BATCH_RESCUE_TIMEOUT_MS = 5200;

/**
 * @param {{ sr?: number, eu?: number, signal?: AbortSignal }} [slotBumps] — mosaic batch: jitter + optional wave abort.
 */
function runSourceWithTimeout(fn, term, count, timeoutMs, slotBumps) {
  var cap = timeoutMs || MOSAIC_BATCH_SOURCE_TIMEOUT_MS;
  slotBumps = slotBumps || {};
  var waveSig = slotBumps.signal || null;
  function runCore() {
    return new Promise(function(resolve) {
      var timer = setTimeout(function() { resolve([]); }, cap);
      var p;
      var mosaicOpts = {
        mosaicBatch: true,
        mosaicWaveSignal: waveSig,
        mosaicPageBump: slotBumps.mosaicPageBump != null ? slotBumps.mosaicPageBump | 0 : 0,
      };
      if (fn === s.fetchWikimedia) {
        mosaicOpts.mosaicSrOffsetBump = slotBumps.sr | 0;
        p = fn(term, count, mosaicOpts);
      } else if (fn === s.fetchEuropeana) {
        mosaicOpts.euStartBump = slotBumps.eu | 0;
        p = fn(term, count, mosaicOpts);
      } else {
        p = fn(term, count, mosaicOpts);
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
  if (fn !== s.fetchWikimedia && fn !== s.fetchEuropeana) {
    return getOrRunMosaicInflight(mosaicInflightKey(fn, term, slotBumps.mosaicClientSlot), runCore);
  }
  return runCore();
}

/** Round-robin by _slideshowFetcher so streamed/returned order is not one archive at a time. */
function mosaicInterleaveWorksByFetcher(works) {
  if (!works || works.length < 3) return works;
  var buckets = Object.create(null);
  var order = [];
  var i;
  var w;
  var src;
  for (i = 0; i < works.length; i++) {
    w = works[i];
    src = (w && w._slideshowFetcher) || 'unknown';
    if (!buckets[src]) {
      buckets[src] = [];
      order.push(src);
    }
    buckets[src].push(w);
  }
  var out = [];
  var idx;
  var progressed = true;
  while (out.length < works.length && progressed) {
    progressed = false;
    for (idx = 0; idx < order.length; idx++) {
      src = order[idx];
      if (buckets[src].length) {
        out.push(buckets[src].shift());
        progressed = true;
      }
    }
  }
  return out.length ? out : works;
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
  // AIC/Met: cap at ~8% of batch so they can't solo-fill the grid when others fail.
  if (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet') {
    return Math.max(1, Math.ceil(want / 12));
  }
  // Book/library-heavy: one source shouldn't exceed ~10% of the grid.
  if (
    fetcherName === 'fetchBHL' || fetcherName === 'fetchHeidelberg' ||
    fetcherName === 'fetchPolona' || fetcherName === 'fetchBodleian' ||
    fetcherName === 'fetchInternetArchive' || fetcherName === 'fetchWellcome'
  ) {
    return Math.max(2, Math.ceil(want / 10));
  }
  return Math.max(4, Math.ceil(want / 5));
}

function fillWorksFromPool(pool, want, excludeSet, seenFp, strictVisual, themeMarathon) {
  var works = [];
  var i;
  var w;
  var a;
  var b;
  var stratLimit = Math.min(8, Math.max(1, Math.ceil(want / 2)));
  var takenSrc = Object.create(null);
  var seenSeries = Object.create(null);
  var themeCap = mosaicMaxTilesPerTheme(want, themeMarathon);
  var themeCnt = Object.create(null);
  function seriesBlocked(row) {
    var sk = mosaicTitleSeriesKey(row);
    return sk && seenSeries[sk];
  }
  function seriesMark(row) {
    var sk = mosaicTitleSeriesKey(row);
    if (sk) seenSeries[sk] = true;
  }
  function themeOverCap(row) {
    var th = row && row._theme ? row._theme : '';
    if (!th) return false;
    return (themeCnt[th] || 0) >= themeCap;
  }
  function themeTake(row) {
    var th = row && row._theme ? row._theme : '';
    if (th) themeCnt[th] = (themeCnt[th] || 0) + 1;
  }
  mosaicShuffle(pool);
  for (i = 0; i < pool.length && Object.keys(takenSrc).length < stratLimit && works.length < want; i++) {
    w = pool[i];
    var src0 = w._slideshowFetcher || 'unknown';
    if (takenSrc[src0]) continue;
    if (themeOverCap(w)) continue;
    if (seriesBlocked(w)) continue;
        if (strictVisual && mosaicRowLikelyNonVisual(w)) continue;
        if (workMatchesExclude(w, excludeSet)) continue;
        if (!rowHasImage(w)) continue;
        a = s.imageUrlFingerprint(w.downloadUrl || '');
        b = s.imageUrlFingerprint(w.thumbnailUrl || '');
        if ((a && seenFp[a]) || (b && seenFp[b])) continue;
        takenSrc[src0] = true;
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    seriesMark(w);
    themeTake(w);
    works.push(w);
  }
  var srcCnt = Object.create(null);
  for (i = 0; i < pool.length && works.length < want; i++) {
    w = pool[i];
    if (themeOverCap(w)) continue;
    if (seriesBlocked(w)) continue;
    if (strictVisual && mosaicRowLikelyNonVisual(w)) continue;
    if (workMatchesExclude(w, excludeSet)) continue;
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    var src = w._slideshowFetcher || 'unknown';
    if ((srcCnt[src] || 0) >= mosaicSrcTierCap(src, want)) continue;
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    seriesMark(w);
    srcCnt[src] = (srcCnt[src] || 0) + 1;
    themeTake(w);
    works.push(w);
  }
  /* Third pass: fill remaining slots — prefer non–text-page rows; apply source caps only when
   * stratify + capped passes already delivered a full batch. */
  if (works.length < want) {
    var pass12Count = works.length;
    var ordered = pool.slice();
    ordered.sort(function(a, b) {
      var sa = mosaicRowLikelyNonVisual(a) ? 1 : 0;
      var sb = mosaicRowLikelyNonVisual(b) ? 1 : 0;
      return sa - sb;
    });
    for (i = 0; i < ordered.length && works.length < want; i++) {
      w = ordered[i];
      if (themeOverCap(w) && pass12Count >= want) continue;
      if (seriesBlocked(w)) continue;
      if (strictVisual && mosaicRowLikelyNonVisual(w)) continue;
      if (workMatchesExclude(w, excludeSet)) continue;
      if (!rowHasImage(w)) continue;
      a = s.imageUrlFingerprint(w.downloadUrl || '');
      b = s.imageUrlFingerprint(w.thumbnailUrl || '');
      if ((a && seenFp[a]) || (b && seenFp[b])) continue;
      var src2 = w._slideshowFetcher || 'unknown';
      if (pass12Count >= want && (srcCnt[src2] || 0) >= mosaicSrcTierCap(src2, want)) continue;
      if (a) seenFp[a] = true;
      if (b && b !== a) seenFp[b] = true;
      seriesMark(w);
      if (pass12Count >= want) srcCnt[src2] = (srcCnt[src2] || 0) + 1;
      themeTake(w);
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
  var isFresh = !!opts.fresh;
  var excludeEffective = mergeBatchExcludeWithServerRecent(excludeClient, isFresh);
  var clientSlotRaw = Number(opts.slot);
  if (!Number.isFinite(clientSlotRaw)) clientSlotRaw = 0;
  var clientSlot = Math.max(0, Math.min(2, clientSlotRaw | 0));
  var streamWorkCb = typeof opts.onStreamWork === 'function' ? opts.onStreamWork : null;

  var waveSize = Math.min(mosaicBatchAllFetchers().length, Math.min(24, Math.max(16, Math.ceil(want * 0.58))));
  var perCallN = Math.max(9, Math.min(18, Math.ceil(want / Math.max(6, waveSize * 0.4)) + 2));
  var rowCapPerFetcher = Math.max(5, Math.min(16, Math.ceil((want * 0.9) / Math.max(8, waveSize))));

  var pool = [];
  var poolFetcherCnt = Object.create(null);
  var poolPerFetcherCap = Math.max(4, Math.ceil(want / 5));
  var poolHvMuseumCap = Math.max(2, Math.ceil(want / 9));
  var poolBookHeavyCap = isFresh
    ? Math.max(1, Math.ceil(want / 14))
    : Math.max(2, Math.ceil(want / 10));
  if (isFresh) {
    mosaicGlobalUsedTermsClear();
    mosaicInflightClearAll();
    mosaicWarmPurgeForFresh();
  }
  mosaicGlobalUsedTermsPrune();
  var batchUsedTerms = Object.create(null);
  mosaicGlobalUsedTermsSeedInto(batchUsedTerms);
  var museumBookHeavyCap = isFresh ? 1 : 2;
  var themeSession =
    opts.themeSession != null && String(opts.themeSession).trim()
      ? String(opts.themeSession).trim().slice(0, 128)
      : '';
  var themeMarathon = !!themeSession;
  var themeProgressOut =
    opts.themeProgressOut && typeof opts.themeProgressOut === 'object'
      ? opts.themeProgressOut
      : null;

  function publishThemeProgress() {
    if (!themeProgressOut) return;
    var st = mosaicThemeSessionStatus(themeSession);
    themeProgressOut.themesRemaining = st.themesRemaining;
    themeProgressOut.themesInLap = st.themesInLap;
    themeProgressOut.lap = st.lap;
  }

  async function runWave(fetcherFns, timeoutOverrideMs) {
    var waveCap = timeoutOverrideMs != null && timeoutOverrideMs > 0 ? timeoutOverrideMs : MOSAIC_BATCH_SOURCE_TIMEOUT_MS;
    var fastOnly = fetcherFns.every(function(f) {
      return f === s.fetchWikimedia || f === s.fetchEuropeana;
    });
    var usedTermLower = batchUsedTerms;
    var perFetcherRowCount = Object.create(null);
    var srBandLo = [0, 2667, 5334][clientSlot];
    var srBandHi = [2666, 5333, 8000][clientSlot];
    var srSpan = srBandHi - srBandLo + 1;
    var euBandLo = [0, 8334, 16667][clientSlot];
    var euBandHi = [8333, 16666, 25000][clientSlot];
    var euSpan = euBandHi - euBandLo + 1;
    var waveSr = srBandLo + randBelow(srSpan);
    var waveEu = euBandLo + randBelow(euSpan);
    var waveAbort = new AbortController();
    var themePick = await mosaicPickWaveThemes(fetcherFns.length, themeSession);
    var meta = [];
    var ix;
    var tk;
    var tm;
    var lb;
    var fn;
    for (ix = 0; ix < fetcherFns.length; ix++) {
      fn = fetcherFns[ix];
      tk = themePick[ix] || randomThemeKey();
      tm = mosaicPickBatchTerm(fn, tk, usedTermLower);
      lb = themeLabel(tk);
      meta.push({ themeKey: tk, term: tm, label: lb, fn: fn });
    }

    function pushRowsForMeta(wm, rows) {
      if (!Array.isArray(rows) || !rows.length) return;
      mosaicShuffle(rows);
      var fn2 = wm.fn;
      var fname = fn2 && fn2.name ? fn2.name : 'fetch';
      var j;
      var row;
      for (j = 0; j < rows.length; j++) {
        row = rows[j];
        if (!rowHasImage(row)) continue;
        if (mosaicShouldSkipTextPageRow(row, pool.length, want, isFresh)) continue;
        var fc = perFetcherRowCount[fname] || 0;
        var cap = rowCapPerFetcher;
        if (fastOnly && (fname === 'fetchWikimedia' || fname === 'fetchEuropeana')) {
          cap = Math.min(48, want + 12);
        } else if (fname === 'fetchWikimedia' || fname === 'fetchEuropeana') {
          cap = Math.min(22, rowCapPerFetcher + 10);
        }
        if (fc >= cap) continue;
        if (fname !== 'fetchWikimedia' && fname !== 'fetchEuropeana') {
          var pfc = poolFetcherCnt[fname] || 0;
          var effectivePoolCap;
          if (fname === 'fetchChicago' || fname === 'fetchMet') {
            effectivePoolCap = poolHvMuseumCap;
          } else if (
            fname === 'fetchBHL' || fname === 'fetchHeidelberg' ||
            fname === 'fetchPolona' || fname === 'fetchBodleian' ||
            fname === 'fetchInternetArchive' || fname === 'fetchWellcome'
          ) {
            effectivePoolCap = poolBookHeavyCap;
          } else {
            effectivePoolCap = poolPerFetcherCap;
          }
          if (pfc >= effectivePoolCap) continue;
          poolFetcherCnt[fname] = pfc + 1;
        }
        perFetcherRowCount[fname] = fc + 1;
        var aw = annotateWork(row, wm.themeKey, wm.term, wm.label, fname);
        pool.push(aw);
        if (streamWorkCb) {
          mosaicTryStreamWork(aw, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want);
        }
      }
    }

    var wavePromises = meta.map(function(wm, idx) {
      var fn3 = wm.fn;
      var callFn3 = (fn3 === s.fetchWikimedia) ? mosaicFetchWikimedia : fn3;
      var slotSr = srBandLo + ((waveSr + idx * 9973 + randBelow(997)) % srSpan);
      var slotEu = euBandLo + ((waveEu + idx * 10007 + randBelow(503)) % euSpan);
      var nAsk = perCallN;
      if (fastOnly && (fn3 === s.fetchWikimedia || fn3 === s.fetchEuropeana)) {
        nAsk = Math.min(55, Math.max(want + 12, 32));
      } else if (fn3 === s.fetchWikimedia || fn3 === s.fetchEuropeana) {
        nAsk = Math.min(28, perCallN + 10);
      }
      return runSourceWithTimeout(callFn3, wm.term, nAsk, waveCap, {
        sr: slotSr,
        eu: slotEu,
        signal: waveAbort.signal,
        mosaicClientSlot: clientSlot,
        mosaicPageBump: (clientSlot * 10007 + idx * 997 + randBelow(5000)) | 0,
      }).then(function(rows) {
        pushRowsForMeta(wm, rows);
        if (mosaicWaveShouldAbort(pool, want, fetcherFns.length)) {
          try {
            waveAbort.abort();
          } catch (eAb) {}
        }
      });
    });
    try {
      await Promise.all(wavePromises);
    } catch (eAll) {
      /* ignore */
    }
  }

  var seenFp = Object.create(null);
  var seenStreamFp = Object.create(null);
  var streamPerFetcherCnt = Object.create(null);
  var works = [];
  if (!opts._warmRefill) {
    if (isFresh) {
      var maxWarmFresh = Math.floor(want * 0.15);
      if (maxWarmFresh > 0) mosaicWarmDrain(maxWarmFresh, excludeEffective, seenFp, works, true);
    } else {
      var maxWarm = Math.floor(want * 0.3);
      if (maxWarm > 0) mosaicWarmDrain(maxWarm, excludeEffective, seenFp, works);
    }
  }
  if (works.length >= want) {
    mosaicShuffle(works);
    works = mosaicInterleaveWorksByFetcher(works);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms);
    publishThemeProgress();
    if (!opts._warmRefill) scheduleWarmPoolRefill();
    return works.slice(0, want);
  }

  var more;
  var mi;
  var MOSAIC_THEME_BOOSTER_MS = 2500;

  function aggregatorWaveFns() {
    return [s.fetchWikimedia, s.fetchEuropeana];
  }

  function museumWaveFns() {
    return pickMuseumRingSlice(4, museumBookHeavyCap);
  }

  function fastRingFresh() {
    var museums = pickMuseumRingSlice(6, museumBookHeavyCap);
    var r = [s.fetchWikimedia, s.fetchEuropeana].concat(museums);
    mosaicShuffle(r);
    return r;
  }

  function themeBoosterWaveFns() {
    return [s.fetchWikimedia, s.fetchEuropeana, s.fetchWikimedia, s.fetchEuropeana];
  }

  function pullFromPoolIntoWorks() {
    var need = want - works.length;
    if (need <= 0) return;
    more = fillWorksFromPool(pool, need, excludeEffective, seenFp, true, themeMarathon);
    mosaicStreamFilledWorks(more, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want);
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }

  var aggMs = isFresh ? MOSAIC_AGG_WAVE_FRESH_MS : MOSAIC_AGG_WAVE_MS;
  var museumMs = isFresh ? MOSAIC_MUSEUM_WAVE_FRESH_MS : MOSAIC_MUSEUM_WAVE_MS;
  await Promise.all([
    runWave(aggregatorWaveFns(), aggMs),
    runWave(museumWaveFns(), museumMs),
  ]);
  if (pool.length >= 2) pullFromPoolIntoWorks();
  if (
    !isFresh &&
    !opts._warmRefill &&
    works.length < Math.min(4, Math.ceil(want * 0.35)) &&
    mosaicDistinctThemeCount(pool, works) < Math.min(6, Math.max(1, Math.floor(want / 3)))
  ) {
    await runWave(themeBoosterWaveFns(), MOSAIC_THEME_BOOSTER_MS);
  }
  pullFromPoolIntoWorks();
  if (works.length >= Math.ceil(want * 0.75)) {
    mosaicShuffle(works);
    works = mosaicInterleaveWorksByFetcher(works);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms);
    publishThemeProgress();
    if (!opts._warmRefill && pool.length) {
      var seenFpWarmEarly = Object.assign(Object.create(null), seenFp);
      mosaicSurplusToWarmPool(pool, seenFpWarmEarly, 48, true);
      scheduleWarmPoolRefill();
    }
    console.log('[mosaic] n=' + want + ' got=' + works.length + ' early75');
    return works.slice(0, want);
  }
  if (works.length >= 1) {
    mosaicShuffle(works);
    works = mosaicInterleaveWorksByFetcher(works);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms);
    if (!opts._warmRefill && pool.length) {
      var seenFpWarmA = Object.assign(Object.create(null), seenFp);
      mosaicSurplusToWarmPool(pool, seenFpWarmA, 48, true);
      scheduleWarmPoolRefill();
    }
    var _d1 = Object.create(null);
    for (var _i1 = 0; _i1 < works.length; _i1++) {
      var _f1 = works[_i1]._slideshowFetcher || '?';
      _d1[_f1] = (_d1[_f1] || 0) + 1;
    }
    publishThemeProgress();
    console.log('[mosaic] n=' + want + ' got=' + works.length + ' ' + JSON.stringify(_d1));
    return works;
  }
  await Promise.all([
    runWave(fastRingFresh(), MOSAIC_FAST_WAVE_MORE_MS),
    runWave(fastRingFresh(), MOSAIC_FAST_WAVE_MORE_MS),
  ]);
  works = fillWorksFromPool(pool, want, excludeEffective, seenFp, true, themeMarathon);

  if (works.length === 0) {
    await runWave(pickShuffledBatchFetchers(Math.min(8, waveSize)), null);
    more = fillWorksFromPool(pool, want, excludeEffective, seenFp, true, themeMarathon);
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  if (works.length === 0) {
    await runWave(pickShuffledBatchFetchers(Math.min(10, waveSize)), MOSAIC_BATCH_RESCUE_TIMEOUT_MS);
    more = fillWorksFromPool(pool, want - works.length, excludeEffective, seenFp, true, themeMarathon);
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  mosaicShuffle(works);
  works = mosaicInterleaveWorksByFetcher(works);
  recordMosaicBatchReturnedWorks(works);
  mosaicGlobalUsedTermsSyncFrom(batchUsedTerms);
  publishThemeProgress();
  if (!opts._warmRefill && pool.length) {
    var seenFpWarmB = Object.assign(Object.create(null), seenFp);
    mosaicSurplusToWarmPool(pool, seenFpWarmB, 48, true);
    scheduleWarmPoolRefill();
  }
  var _dist = Object.create(null);
  for (var _di = 0; _di < works.length; _di++) {
    var _df = works[_di]._slideshowFetcher || '?';
    _dist[_df] = (_dist[_df] || 0) + 1;
  }
  console.log('[mosaic] n=' + want + ' got=' + works.length + ' ' + JSON.stringify(_dist));
  return works;
}

async function streamRandomSlideshowWorksBatch(opts, onWork) {
  return fetchRandomSlideshowWorksBatch(Object.assign({}, opts, { onStreamWork: onWork }));
}

module.exports = {
  fetchRandomSlideshowWork,
  fetchRandomSlideshowWorksBatch,
  streamRandomSlideshowWorksBatch,
  randomMosaicContext,
  mosaicRowLikelyTextPage,
  mosaicRowLikelyDocumentScan,
  mosaicRowLikelyNonVisual,
  mosaicTitleSeriesKey,
  mosaicTermLooksDocumentary,
  mergeBatchExcludeWithServerRecent,
  mosaicBatchBroadArtTerm,
  mosaicBatchTermForTheme,
  mosaicBatchTermForSlot,
  mosaicPickBatchTerm,
  mosaicBatchRandomSearchString,
  mosaicBatchSingleRandomTerm,
  mosaicThemeDeckPop,
  mosaicThemeDeckRefill,
  mosaicThemeSessionTake,
  mosaicThemeSessionTakeUnlocked,
  mosaicThemeSessionStatus,
  mosaicMaxTilesPerTheme,
  mosaicDistinctThemeCount,
  mosaicWaveShouldAbort,
  mosaicStreamCapForFetcher,
  mosaicFetcherRingSortKey,
  MOSAIC_THEME_COUNT,
  MOSAIC_BROAD_VISUAL_TERMS,
  MOSAIC_BROAD_DOCUMENTARY_TERMS,
  pickMuseumRingSlice,
  mosaicShuffle,
};
