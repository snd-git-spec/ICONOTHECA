'use strict';

const crypto = require('crypto');
const { mosaicTermSamplerPick } = require('./mosaic-term-sampler');
const {
  mosaicTermLooksMapHeavy,
  mosaicRowLikelyMap,
  mosaicThemeShouldDeferInQueue,
  mosaicThemeAllowsMaps,
  mosaicThemeExcludedFromMosaic,
  mosaicFilterBatchRows,
} = require('./mosaic-content-filter');

/**
 * Mosaic-specific Wikimedia throttle.
 * The mosaic fires 2 parallel batches × up to 3 waves = up to 6 concurrent
 * fetchWikimedia calls, each making 2+ HTTP requests to commons.wikimedia.org.
 * That immediately triggers their rate limit ("You are making too many requests").
 * This semaphore caps concurrent mosaic Wikimedia calls at 5, with a 600ms cooldown
 * between releases so we stay well under their rate limit. When at capacity the
 * call waits up to 400ms for a slot then makes a second attempt before giving up,
 * so no parallel batch silently loses its Wikimedia contribution.
 */
var _mosaicWikiSem = 0;
var MOSAIC_WIKI_MAX_CONCURRENT = 3;
function mosaicFetchWikimedia(term, n, opts) {
  function runOnce() {
    _mosaicWikiSem++;
    return s.fetchWikimedia(term, n, opts).finally(function() {
      setTimeout(function() { _mosaicWikiSem--; }, 800);
    });
  }
  if (_mosaicWikiSem >= MOSAIC_WIKI_MAX_CONCURRENT) {
    return new Promise(function(resolve) {
      setTimeout(function() {
        if (_mosaicWikiSem < MOSAIC_WIKI_MAX_CONCURRENT) {
          runOnce().then(resolve);
          return;
        }
        /* Second wait before giving up. */
        setTimeout(function() {
          if (_mosaicWikiSem >= MOSAIC_WIKI_MAX_CONCURRENT) {
            resolve([]);
            return;
          }
          runOnce().then(resolve);
        }, 600);
      }, 400);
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
/** Chicago/Met only via MOSAIC_WAVE_MUSEUMS ring — not in direct rescue shuffle. */
var MOSAIC_FETCHERS_DIRECT = [
  s.fetchCleveland, s.fetchWellcome, s.fetchWikimedia, s.fetchMfa,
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
var MOSAIC_MAX_CLIENT_SLOTS = 8;

function mosaicClientSlotBands(clientSlot, numSlots) {
  numSlots = numSlots || MOSAIC_MAX_CLIENT_SLOTS;
  var slot = Math.max(0, Math.min(numSlots - 1, clientSlot | 0));
  var srLo = Math.floor((8001 * slot) / numSlots);
  var srHi = Math.floor((8001 * (slot + 1)) / numSlots) - 1;
  if (srHi < srLo) srHi = srLo;
  var euLo = Math.floor((25001 * slot) / numSlots);
  var euHi = Math.floor((25001 * (slot + 1)) / numSlots) - 1;
  if (euHi < euLo) euHi = euLo;
  return { srLo: srLo, srHi: srHi, euLo: euLo, euHi: euHi };
}

/**
 * One museum for a parallel client slot (distinct per slot 0..7).
 */
function pickMuseumForSlot(slot) {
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
  var start = (slot + _mosaicMuseumRingIdx) % len;
  var scan = 0;
  while (scan < len) {
    var idx = (start + scan) % len;
    scan++;
    var fn = ring[idx];
    var nm = fn && fn.name ? fn.name : '';
    if (nm === 'fetchChicago' || nm === 'fetchMet') continue;
    if (nm && !_mosaicFetcherCounts[nm]) _mosaicFetcherCounts[nm] = 1;
    return fn;
  }
  return ring[start];
}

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

/**
 * Spread-wave museum slice — excludes Chicago/Met (rescue-only).
 */
function pickMuseumRingSliceForSpread(n, maxBookHeavy) {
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
    if (nm === 'fetchChicago' || nm === 'fetchMet') continue;
    if (mosaicFetcherIsBookHeavy(nm) && bookHeavyCount >= maxBookHeavy) continue;
    if (mosaicFetcherIsBookHeavy(nm)) bookHeavyCount++;
    result.push(fn);
  }
  for (; result.length < n; scan++) {
    var idx2 = (rot + _mosaicMuseumRingIdx + scan) % len;
    var fn2 = ring[idx2];
    var nm2 = fn2 && fn2.name ? fn2.name : '';
    if (nm2 === 'fetchChicago' || nm2 === 'fetchMet') continue;
    result.push(fn2);
  }
  _mosaicMuseumRingIdx += n;
  if (_mosaicMuseumRingIdx % len === 0) {
    mosaicShuffle(MOSAIC_WAVE_MUSEUMS);
  }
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
var MOSAIC_SESSION_USED_TERM_TTL_MS = 30 * 60 * 1000;
var MOSAIC_THEME_COOLDOWN_PCT = 35;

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

function mosaicGlobalUsedTermsSyncFrom(batchUsed, themeSession) {
  var expiry = Date.now() + (themeSession ? MOSAIC_SESSION_USED_TERM_TTL_MS : MOSAIC_GLOBAL_USED_TERM_TTL_MS);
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

function mosaicVisualTermsFromPool(pool, themeKey) {
  if (!pool || !pool.length) return [];
  var vis = [];
  var i;
  var allowMapTerms = mosaicThemeAllowsMaps(themeKey);
  for (i = 0; i < pool.length; i++) {
    if (mosaicTermLooksDocumentary(pool[i])) continue;
    if (!allowMapTerms && mosaicTermLooksMapHeavy(pool[i])) continue;
    vis.push(pool[i]);
  }
  return vis;
}

function mosaicThemeDeferToTail(keys) {
  if (!keys || !keys.length) return keys;
  var early = [];
  var defer = [];
  var i;
  for (i = 0; i < keys.length; i++) {
    if (mosaicThemeShouldDeferInQueue(keys[i]) || mosaicThemeExcludedFromMosaic(keys[i])) {
      defer.push(keys[i]);
    } else {
      early.push(keys[i]);
    }
  }
  return early.concat(defer);
}

function mosaicThemeSessionFilterKeys(keys) {
  if (!keys || !keys.length) return keys;
  return keys.filter(function(k) {
    return !mosaicThemeExcludedFromMosaic(k);
  });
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

function worksDistinctFetcherCount(works) {
  return poolDistinctFetcherCount(works);
}

function mosaicBatchMinWant(want) {
  return Math.max(4, Math.ceil(want * 0.35));
}

function mosaicBatchMinSources(want) {
  return Math.min(3, Math.max(2, Math.ceil(want / 5)));
}

/** True when a batch may return without running rescue waves (needs count + archive spread). */
function mosaicBatchEarlyReturnOk(works, want) {
  if (!works || !works.length) return false;
  return (
    works.length >= mosaicBatchMinWant(want) &&
    worksDistinctFetcherCount(works) >= mosaicBatchMinSources(want)
  );
}

/** Max tiles from any single fetcher in one assembled batch (~20% of grid). */
function mosaicSrcShareCap(want) {
  return Math.max(2, Math.ceil(want * 0.2));
}

function mosaicSrcShareCapForFetcher(fetcherName, want) {
  if (want <= 18 && (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet')) return 1;
  return mosaicSrcShareCap(want);
}

function mosaicEffectiveSrcCap(fetcherName, want) {
  return Math.min(mosaicSrcTierCap(fetcherName, want), mosaicSrcShareCapForFetcher(fetcherName, want));
}

function srcAtShareCap(srcCnt, fetcherName, want) {
  return (srcCnt[fetcherName] || 0) >= mosaicSrcShareCapForFetcher(fetcherName, want);
}

function mosaicFetcherIsHeavyMuseum(fetcherName) {
  return fetcherName === 'fetchChicago' || fetcherName === 'fetchMet';
}

function mosaicStreamOtherFetcherCount(streamPerFetcherCnt) {
  var k;
  var n = 0;
  for (k in streamPerFetcherCnt) {
    if (!streamPerFetcherCnt.hasOwnProperty(k)) continue;
    if (!mosaicFetcherIsHeavyMuseum(k) && streamPerFetcherCnt[k] > 0) n++;
  }
  return n;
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

function mosaicWarmDrain(want, excludeSet, seenFp, outWorks, visualOnly, skipHeavyMuseums) {
  mosaicShuffle(MOSAIC_WARM_POOL);
  var stratLimit = Math.min(4, Math.max(1, want));
  var takenSrc = Object.create(null);
  var srcCnt = Object.create(null);
  var i;
  var w;
  var a;
  var b;
  var src;
  var now = Date.now();

  function warmRowOk(w) {
    if (skipHeavyMuseums && mosaicFetcherIsHeavyMuseum(w._slideshowFetcher || '')) return false;
    if (visualOnly && mosaicRowLikelyNonVisual(w)) return false;
    // Always reject map-excluded-theme rows regardless of w._theme allowance —
    // the current wave may not be a map wave, so these must never reach the grid.
    if (mosaicThemeExcludedFromMosaic(w && w._theme)) return false;
    if (mosaicRowLikelyMap(w)) return false;
    if (w._warmAt && now - w._warmAt > MOSAIC_WARM_MAX_AGE_MS) return false;
    if (workMatchesExclude(w, excludeSet)) return false;
    if (!rowHasImage(w)) return false;
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) return false;
    return true;
  }

  function warmTakeAt(i) {
    w = MOSAIC_WARM_POOL[i];
    if (!warmRowOk(w)) return false;
    src = w._slideshowFetcher || 'unknown';
    if (srcAtShareCap(srcCnt, src, want)) return false;
    if ((srcCnt[src] || 0) >= mosaicEffectiveSrcCap(src, want)) return false;
    MOSAIC_WARM_POOL.splice(i, 1);
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    srcCnt[src] = (srcCnt[src] || 0) + 1;
    outWorks.push(w);
    return true;
  }

  for (i = MOSAIC_WARM_POOL.length - 1; i >= 0 && Object.keys(takenSrc).length < stratLimit && outWorks.length < want; i--) {
    w = MOSAIC_WARM_POOL[i];
    if (!warmRowOk(w)) {
      if (w._warmAt && now - w._warmAt > MOSAIC_WARM_MAX_AGE_MS) MOSAIC_WARM_POOL.splice(i, 1);
      continue;
    }
    src = w._slideshowFetcher || 'unknown';
    if (takenSrc[src]) continue;
    if (warmTakeAt(i)) takenSrc[src] = true;
  }
  for (i = MOSAIC_WARM_POOL.length - 1; i >= 0 && outWorks.length < want; i--) {
    w = MOSAIC_WARM_POOL[i];
    if (!warmRowOk(w)) {
      if (w._warmAt && now - w._warmAt > MOSAIC_WARM_MAX_AGE_MS) MOSAIC_WARM_POOL.splice(i, 1);
      continue;
    }
    src = w._slideshowFetcher || 'unknown';
    if (skipHeavyMuseums && (srcCnt[src] || 0) >= 1) continue;
    warmTakeAt(i);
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

function mosaicWarmEvictMapRows() {
  var i;
  for (i = MOSAIC_WARM_POOL.length - 1; i >= 0; i--) {
    if (mosaicRowLikelyMap(MOSAIC_WARM_POOL[i])) MOSAIC_WARM_POOL.splice(i, 1);
  }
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
    if (mosaicFetcherIsHeavyMuseum(fnm)) {
      MOSAIC_WARM_POOL.splice(i, 1);
      continue;
    }
    if (mosaicFetcherIsBookHeavy(fnm)) {
      MOSAIC_WARM_POOL.splice(i, 1);
      continue;
    }
    sk = mosaicSourceUrlExcludeKey(w);
    if (sk && stickySet.has(sk)) MOSAIC_WARM_POOL.splice(i, 1);
  }
  mosaicWarmEvictMapRows();
}

function mosaicWarmChicagoCount() {
  var n = 0;
  var i;
  for (i = 0; i < MOSAIC_WARM_POOL.length; i++) {
    if (mosaicFetcherIsHeavyMuseum(MOSAIC_WARM_POOL[i]._slideshowFetcher || '')) n++;
  }
  return n;
}

function mosaicWarmEvictOldestChicago() {
  var i;
  for (i = 0; i < MOSAIC_WARM_POOL.length; i++) {
    if (mosaicFetcherIsHeavyMuseum(MOSAIC_WARM_POOL[i]._slideshowFetcher || '')) {
      MOSAIC_WARM_POOL.splice(i, 1);
      return;
    }
  }
}

function mosaicDistinctThemeCountForFetcher(works, fetcherName) {
  var seen = Object.create(null);
  var i;
  var f;
  var t;
  for (i = 0; i < works.length; i++) {
    f = works[i]._slideshowFetcher || '';
    if (f !== fetcherName) continue;
    t = works[i]._theme;
    if (t) seen[String(t)] = true;
  }
  return Object.keys(seen).length;
}

function mosaicDeepMixCap(want) {
  return Math.min(3, Math.max(2, Math.ceil(want / 4)));
}

/** Trim excess Chicago/Met and single-source monoliths unless deep theme mix. */
function mosaicDiversityTrim(works, want) {
  if (!works || !works.length) return works;
  var dist = worksDistinctFetcherCount(works);
  var ch = 0;
  var i;
  var out = [];
  for (i = 0; i < works.length; i++) {
    if (mosaicFetcherIsHeavyMuseum(works[i]._slideshowFetcher || '')) ch++;
  }
  var trimmed;
  if (ch <= 1 || dist >= 3) {
    trimmed = works.slice(0, want);
  } else {
    var kept = 0;
    for (i = 0; i < works.length && out.length < want; i++) {
      var f = works[i]._slideshowFetcher || '';
      if (mosaicFetcherIsHeavyMuseum(f)) {
        if (kept >= 1) continue;
        kept++;
      }
      out.push(works[i]);
    }
    if (out.length) console.log('[mosaic] diversity-trim chicago ' + ch + ' -> ' + kept + ' dist=' + dist);
    trimmed = out.length ? out : works.slice(0, want);
  }
  if (worksDistinctFetcherCount(trimmed) >= 3) return trimmed;
  var byFetcher = Object.create(null);
  var out2 = [];
  var cnt;
  var themes;
  var cap;
  var fn;
  for (i = 0; i < trimmed.length; i++) {
    fn = trimmed[i]._slideshowFetcher || 'unknown';
    cnt = byFetcher[fn] || 0;
    themes = mosaicDistinctThemeCountForFetcher(trimmed, fn);
    cap = themes >= 3 ? mosaicDeepMixCap(want) : 1;
    if (cnt >= cap) continue;
    byFetcher[fn] = cnt + 1;
    out2.push(trimmed[i]);
    if (out2.length >= want) break;
  }
  return out2.length ? out2 : trimmed;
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
    if (mosaicThemeExcludedFromMosaic(w && w._theme)) continue;
    if (mosaicRowLikelyMap(w)) continue;
    if (skipBookHeavy) {
      fnm = w._slideshowFetcher || '';
      if (mosaicFetcherIsBookHeavy(fnm) || mosaicRowLikelyNonVisual(w) || mosaicRowLikelyMap(w)) continue;
    }
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    if (!rowHasImage(w)) continue;
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    fnm = w._slideshowFetcher || '';
    if (mosaicFetcherIsHeavyMuseum(fnm)) {
      while (mosaicWarmChicagoCount() >= 2) mosaicWarmEvictOldestChicago();
    }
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
      n: 8,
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
/** Consecutive waves in which a fetcher contributed 0 rows to pool. Resets on first success. */
var _mosaicFetcherZeroStreaks = Object.create(null);

/** Sort key for museum ring — penalise fast high-volume museums so they don't front every slice.
 *  Also penalise sources that keep returning empty (broken API) so working sources get priority. */
function mosaicFetcherRingSortKey(fetcherName) {
  var c = _mosaicFetcherCounts[fetcherName] || 0;
  var zp = Math.min((_mosaicFetcherZeroStreaks[fetcherName] || 0) * 2, 12);
  if (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet') return c + 18 + zp;
  return c + zp;
}

/** Max SSE `work` events per fetcher per batch (stricter than pool caps — streaming bypasses fillWorksFromPool). */
function mosaicStreamCapForFetcher(fetcherName, want, streamPerFetcherCnt) {
  if (fetcherName === 'fetchChicago' || fetcherName === 'fetchMet') {
    if (want <= 12 && mosaicStreamOtherFetcherCount(streamPerFetcherCnt || Object.create(null)) < 1) {
      return 0;
    }
    if (want <= 18) return 1;
    return 2;
  }
  if (fetcherName === 'fetchWikimedia' || fetcherName === 'fetchEuropeana') {
    if (want <= 12) return 3;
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
  if (mosaicRowLikelyMap(w)) return false;
  var fname = w._slideshowFetcher || '?';
  if (
    mosaicFetcherIsHeavyMuseum(fname) &&
    mosaicStreamOtherFetcherCount(streamPerFetcherCnt) < 1
  ) {
    return false;
  }
  var sc = streamPerFetcherCnt[fname] || 0;
  if (sc >= mosaicStreamCapForFetcher(fname, want, streamPerFetcherCnt)) return false;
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
/** Map/cartography-excluded subset used for all random theme picks outside the session queue. */
var MOSAIC_SAFE_THEME_KEYS = mosaicThemeSessionFilterKeys(THEME_KEYS);
var MOSAIC_ACTIVE_THEME_COUNT = MOSAIC_SAFE_THEME_KEYS.length;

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
  _mosaicThemeDeck = mosaicThemeDeferToTail(mosaicThemeSessionFilterKeys(mosaicShuffle(THEME_KEYS.slice())));
  if (_mosaicRecentThemeKeys.length) {
    var blockCount = Math.ceil(THEME_KEYS.length * (MOSAIC_THEME_COOLDOWN_PCT / 100));
    var blocked = new Set(_mosaicRecentThemeKeys.slice(-blockCount));
    var early = [];
    var late = [];
    var di;
    for (di = 0; di < _mosaicThemeDeck.length; di++) {
      var dk = _mosaicThemeDeck[di];
      if (blocked.has(dk)) late.push(dk);
      else early.push(dk);
    }
    _mosaicThemeDeck = early.concat(late);
  }
  _mosaicThemeDeck = mosaicThemeDeferToTail(_mosaicThemeDeck);
}

function mosaicThemeSessionBuildQueue(rec) {
  var deck = mosaicThemeSessionFilterKeys(mosaicShuffle(THEME_KEYS.slice()));
  var recent = rec.recentThemes || [];
  var blockCount = Math.ceil(THEME_KEYS.length * (MOSAIC_THEME_COOLDOWN_PCT / 100));
  var blocked = new Set(recent.slice(-blockCount));
  var allowed = [];
  var blockedDeck = [];
  var di;
  for (di = 0; di < deck.length; di++) {
    if (blocked.has(deck[di])) blockedDeck.push(deck[di]);
    else allowed.push(deck[di]);
  }
  var lastUsed = rec.themeLastUsedAt || Object.create(null);
  allowed.sort(function(a, b) {
    return (lastUsed[b] || 0) - (lastUsed[a] || 0);
  });
  return mosaicThemeDeferToTail(allowed.concat(blockedDeck));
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
      queue: mosaicThemeDeferToTail(mosaicThemeSessionFilterKeys(mosaicShuffle(THEME_KEYS.slice()))),
      lap: 1,
      touchedAt: Date.now(),
      themeLastUsedAt: Object.create(null),
      recentThemes: [],
    };
    MOSAIC_THEME_SESSIONS.set(sid, rec);
  } else {
    rec.touchedAt = Date.now();
    if (!rec.themeLastUsedAt) rec.themeLastUsedAt = Object.create(null);
    if (!rec.recentThemes) rec.recentThemes = [];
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
      rec.queue = mosaicThemeSessionBuildQueue(rec);
      rec.lap = (rec.lap || 1) + 1;
    }
    var key = rec.queue.pop();
    out.push(key);
    rec.recentThemes.push(key);
    while (rec.recentThemes.length > MOSAIC_RECENT_THEME_MAX) rec.recentThemes.shift();
    rec.themeLastUsedAt[key] = Date.now();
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

function mosaicThemeSessionAdvance(id, count) {
  mosaicThemeSessionTakeUnlocked(id, Math.max(0, count | 0));
}

function mosaicThemeSessionStatus(id) {
  var total = MOSAIC_ACTIVE_THEME_COUNT;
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

/**
 * Pick `count` themes at random from the full safe pool.
 * No queue, no lap cycling — pure random with a short cooldown so the exact
 * same theme doesn't appear twice in consecutive waves.
 */
function mosaicPickWaveThemes(count, themeSession) {
  var n = Math.max(1, count | 0);
  var out = [];
  var usedInPick = Object.create(null);
  var recentSet = new Set(_mosaicRecentThemeKeys.slice(-Math.min(64, Math.floor(MOSAIC_ACTIVE_THEME_COUNT / 3))));
  var tries = 0;
  while (out.length < n && tries < n * 20) {
    tries++;
    var key = pickRandom(MOSAIC_SAFE_THEME_KEYS);
    if (!key || usedInPick[key]) continue;
    if (recentSet.has(key) && out.length < n) {
      // Allow a recently-used theme as a last resort if we're running out of options
      if (MOSAIC_ACTIVE_THEME_COUNT - recentSet.size > out.length) continue;
    }
    usedInPick[key] = true;
    out.push(key);
    mosaicRecentThemePush(key);
  }
  // Fill any remaining slots with pure random picks (no cooldown) if necessary
  while (out.length < n) {
    out.push(pickRandom(MOSAIC_SAFE_THEME_KEYS) || MOSAIC_SAFE_THEME_KEYS[0]);
  }
  return Promise.resolve(out);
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
  // Use raw theme terms directly — the discovery-search expanded list generates compound
  // garbage like "chromolithograph samaritan" that returns zero results from real archive APIs.
  var theme = THEMES[themeKey];
  var pool = (theme && Array.isArray(theme.terms) && theme.terms.length > 0)
    ? theme.terms.slice()
    : expandedTermsAndAnchorsMergedForTheme(themeKey).slice();
  if (!pool.length) pool.push(String(themeKey).replace(/_/g, ' '));
  MOSAIC_TERM_POOL_CACHE[themeKey] = pool;
  return pool;
}

function randomThemeKey() {
  return pickRandom(MOSAIC_SAFE_THEME_KEYS);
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
  // Techniques & media
  'painting','drawing','engraving','etching','woodcut','lithograph','watercolour',
  'print','miniature painting','fresco','tapestry','sculpture','relief',
  // Subjects — people & narrative
  'portrait','figure','allegory','mythological scene','biblical scene',
  'genre scene','hunting scene','battle','procession','court','noble',
  'devotional','religious','sacred','saint','martyr',
  // Subjects — nature & place
  'landscape','botanical illustration','floral ornament','still life',
  'seascape','harbour','canal','ruins','veduta','village','church interior',
  'garden','animal','bird','fish',
  // Decorative & symbolic
  'ornament','decoration','emblem','heraldry','armorial','grotesque',
  'ornamental border','cartouche','ex libris','vignette','symbol',
  'heraldic','allegorical','figurative',
  // Historical periods
  'medieval','renaissance','baroque','rococo','gothic','classical','antique',
  'ancient','antiquity',
  // Material & craft
  'textile','costume','ceramics','jewellery','armour','scientific illustration',
  'architectural drawing','illuminated page','icon','decorative arts',
  // Esoteric
  'alchemy','occult','mystical','esoteric','ritual',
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
    if (mosaicTermLooksMapHeavy(q)) continue;
    low = String(q || '').toLowerCase();
    if (!usedLower[low]) {
      usedLower[low] = true;
      return q;
    }
  }
  for (tries = 0; tries < 50; tries++) {
    q = MOSAIC_BROAD_VISUAL_TERMS[randBelow(MOSAIC_BROAD_VISUAL_TERMS.length)];
    if (mosaicTermLooksMapHeavy(q)) continue;
    low = String(q || '').toLowerCase();
    if (!usedLower[low]) {
      usedLower[low] = true;
      return q;
    }
  }
  q = 'painting';
  low = String(q).toLowerCase();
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
    if (preferVisual && mosaicTermLooksMapHeavy(q)) continue;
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

var MOSAIC_QUERY_SUFFIXES = [
  'painting', 'oil on canvas', '19th century', 'illustration', 'engraving', 'portrait',
];

/** ~30% of museum queries get a rotating visual suffix for API variety. */
function mosaicQueryVariant(term, fetcherName) {
  var q = String(term || '').trim();
  if (!q) return q;
  if (fetcherName === 'fetchWikimedia' || fetcherName === 'fetchEuropeana') return q;
  if (randBelow(100) >= 30) return q;
  var suf = MOSAIC_QUERY_SUFFIXES[randBelow(MOSAIC_QUERY_SUFFIXES.length)];
  return (q + ' ' + suf).trim();
}

function mosaicBatchTermForTheme(themeKey, usedLower, visualOnly, samplerOpts) {
  samplerOpts = samplerOpts || {};
  var pool = mosaicTermPoolForTheme(themeKey);
  var src = pool;
  if (visualOnly) {
    var vis = mosaicVisualTermsFromPool(pool, themeKey);
    if (vis.length >= 4) src = vis;
  }
  // Pick directly from the raw theme term pool — the discovery TermSampler's fallback path
  // generates compound terms designed for semantic search, not direct archive API queries.
  // Truncate to 3 words max: "Chorrera hollow figurine Ecuador" → "Chorrera hollow figurine"
  // so terms are short enough for archive keyword search while staying on-theme.
  var tries = 0;
  var q;
  var low;
  while (tries < 30) {
    tries++;
    q = String(src[randBelow(src.length)] || '').trim();
    if (!q) continue;
    if (visualOnly && mosaicTermLooksDocumentary(q)) continue;
    if (visualOnly && !mosaicThemeAllowsMaps(themeKey) && mosaicTermLooksMapHeavy(q)) continue;
    var words = q.split(/\s+/);
    if (words.length > 3) q = words.slice(0, 3).join(' ');
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  return mosaicBatchBroadArtTerm(usedLower, visualOnly);
}

/** Theme-scoped term for any fetcher; manuscript-heavy themes and 50% of all others → broad visual. */
function mosaicBatchTermForSlot(themeKey, usedLower, visualOnly, samplerOpts) {
  if (themeKeyLooksManuscriptHeavy(themeKey)) {
    return mosaicBatchBroadArtTerm(usedLower, true);
  }
  // 50% broad visual term — increases archive hit rate across the many niche themes
  // that only match a handful of specialised sources when searched with theme-specific terms.
  if (randBelow(100) < 50) {
    return mosaicBatchBroadArtTerm(usedLower, true);
  }
  return mosaicBatchTermForTheme(themeKey, usedLower, !!visualOnly, samplerOpts);
}

/**
 * Mosaic wave term: theme/broad terms so museum APIs return hits (not dual catalog compounds).
 * `themeKey` drives query text and row _theme / _themeLabel via the wave theme pick.
 */
function mosaicPickBatchTerm(fn, themeKey, usedLower, _isFreshUnused, samplerOpts) {
  var fname = fn && fn.name ? fn.name : '';
  // Wikimedia is a general archive — broad visual terms work far better than niche theme terms.
  if (fname === 'fetchWikimedia') {
    return mosaicBatchBroadArtTerm(usedLower, true);
  }
  if (fname === 'fetchEuropeana') {
    // 20% of the time use a raw theme term; 80% broad visual terms.
    if (randBelow(100) < 20) {
      var euThemeTerm = mosaicBatchTermForTheme(themeKey, usedLower, true, samplerOpts);
      if (euThemeTerm && !mosaicTermLooksMapHeavy(euThemeTerm)) return euThemeTerm;
    }
    return mosaicBatchBroadArtTerm(usedLower, true);
  }
  return mosaicBatchTermForSlot(themeKey, usedLower, true, samplerOpts);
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
var MOSAIC_AGG_WAVE_MS = 2800;
var MOSAIC_AGG_WAVE_FRESH_MS = 2400;
var MOSAIC_MUSEUM_WAVE_MS = 2600;
var MOSAIC_MUSEUM_WAVE_FRESH_MS = 2400;
var MOSAIC_MICRO_PHASE1_MS = 650;
var MOSAIC_MICRO_PHASE2_MS = 950;
var MOSAIC_MICRO_PARALLEL_MS = 750;
var MOSAIC_MICRO_RESCUE_MS = 1100;

/** Micro batch: enough pool spread or assembled tiles to skip the next phase. */
function mosaicMicroSpreadReady(pool, assembledLen, want) {
  if (pool.length >= want) return true;
  if (assembledLen >= 2) return true;
  if (pool.length >= 2) return true;
  if (poolDistinctFetcherCount(pool) >= 3 && pool.length >= 3) return true;
  if (assembledLen >= 4 && poolDistinctFetcherCount(pool) >= 2) return true;
  return false;
}
/** Second phase: two parallel fast waves when wave 1 did not fill `want`. */
var MOSAIC_FAST_WAVE_MORE_MS = 5500;

/** Early wave abort — micro batches stop as soon as the pool is usable. */
function mosaicWaveShouldAbort(pool, want, fetcherCount) {
  if (want <= 12) {
    return (
      pool.length >= want ||
      (pool.length >= 3 && poolDistinctFetcherCount(pool) >= 3) ||
      (pool.length >= 2 && poolDistinctFetcherCount(pool) >= 2 && poolMuseumFetcherCount(pool) >= 1)
    );
  }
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
  // Wikimedia and Europeana are our primary variety sources. If we pass the wave
  // abort signal to them, fast-completing museum fetchers will cancel them the
  // moment 2–3 results arrive — leaving us with only map-heavy small museums.
  // Give them their own timeout budget instead so they always run to completion.
  var isWikiOrEu = (fn === mosaicFetchWikimedia || fn === s.fetchEuropeana);
  var waveSig = isWikiOrEu ? null : (slotBumps.signal || null);
  // Wikimedia is rate-limited and rarely responds before 3 s — cap it so it doesn't
  // hold up the wave; Europeana is faster so give it the full budget.
  if (fn === mosaicFetchWikimedia && cap > 3000) cap = 3000;
  function runCore() {
    return new Promise(function(resolve) {
      var timer = setTimeout(function() { resolve([]); }, cap);
      var p;
      var mosaicOpts = {
        mosaicBatch: true,
        mosaicWaveSignal: waveSig,
        mosaicPageBump: slotBumps.mosaicPageBump != null ? slotBumps.mosaicPageBump | 0 : 0,
        mosaicThemeKey: slotBumps.mosaicThemeKey || '',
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
          resolve(mosaicFilterBatchRows(Array.isArray(r) ? r : [], slotBumps.mosaicThemeKey || ''));
        })
        .catch(function() {
          clearTimeout(timer);
          resolve([]);
        });
    });
  }
  if (fn !== s.fetchWikimedia && fn !== s.fetchEuropeana) {
    if (slotBumps.bypassInflight) return runCore();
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

/** Swap tiles so adjacent pairs avoid same fetcher (and theme when possible). */
function mosaicAvoidAdjacentDupes(works) {
  if (!works || works.length < 2) return works;
  var arr = works.slice();
  var maxSwaps = arr.length * 6;
  var swaps = 0;
  var i;
  for (i = 0; i < arr.length - 1 && swaps < maxSwaps; ) {
    var a = arr[i];
    var b = arr[i + 1];
    var sameSrc = (a._slideshowFetcher || '') === (b._slideshowFetcher || '');
    var sameTheme = !!(a._theme && b._theme && a._theme === b._theme);
    if (!sameSrc && !sameTheme) {
      i++;
      continue;
    }
    var j;
    var fixed = false;
    for (j = i + 2; j < arr.length; j++) {
      var c = arr[j];
      var okSrc = (c._slideshowFetcher || '') !== (a._slideshowFetcher || '');
      var okTheme = !a._theme || !c._theme || c._theme !== a._theme;
      if (okSrc && okTheme) {
        var tmp = arr[i + 1];
        arr[i + 1] = c;
        arr[j] = tmp;
        fixed = true;
        swaps++;
        break;
      }
    }
    if (!fixed) i++;
    else i = Math.max(0, i - 1);
  }
  return arr;
}

function mosaicFinalizeWorksOrder(works) {
  if (!works || !works.length) return works;
  mosaicShuffle(works);
  works = mosaicInterleaveWorksByFetcher(works);
  return mosaicAvoidAdjacentDupes(works);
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

function fillWorksFromPool(pool, want, excludeSet, seenFp, strictVisual, themeMarathon, initialSrcCnt) {
  var works = [];
  var i;
  var w;
  var a;
  var b;
  var stratLimit = Math.min(8, Math.max(1, Math.ceil(want / 2)));
  var takenSrc = Object.create(null);
  var srcCnt = Object.create(null);
  if (initialSrcCnt) {
    var _isk;
    for (_isk in initialSrcCnt) srcCnt[_isk] = initialSrcCnt[_isk];
  }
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
    if (srcAtShareCap(srcCnt, src0, want)) continue;
    if (themeOverCap(w)) continue;
    if (seriesBlocked(w)) continue;
        if (strictVisual && mosaicRowLikelyNonVisual(w)) continue;
        if (mosaicRowLikelyMap(w)) continue;
        if (workMatchesExclude(w, excludeSet)) continue;
        if (!rowHasImage(w)) continue;
        a = s.imageUrlFingerprint(w.downloadUrl || '');
        b = s.imageUrlFingerprint(w.thumbnailUrl || '');
        if ((a && seenFp[a]) || (b && seenFp[b])) continue;
        takenSrc[src0] = true;
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    seriesMark(w);
    srcCnt[src0] = (srcCnt[src0] || 0) + 1;
    themeTake(w);
    works.push(w);
  }
  for (i = 0; i < pool.length && works.length < want; i++) {
    w = pool[i];
    if (themeOverCap(w)) continue;
    if (seriesBlocked(w)) continue;
    if (strictVisual && mosaicRowLikelyNonVisual(w)) continue;
    if (mosaicRowLikelyMap(w)) continue;
    if (workMatchesExclude(w, excludeSet)) continue;
    a = s.imageUrlFingerprint(w.downloadUrl || '');
    b = s.imageUrlFingerprint(w.thumbnailUrl || '');
    if ((a && seenFp[a]) || (b && seenFp[b])) continue;
    var src = w._slideshowFetcher || 'unknown';
    if (srcAtShareCap(srcCnt, src, want)) continue;
    if ((srcCnt[src] || 0) >= mosaicEffectiveSrcCap(src, want)) continue;
    if (a) seenFp[a] = true;
    if (b && b !== a) seenFp[b] = true;
    seriesMark(w);
    srcCnt[src] = (srcCnt[src] || 0) + 1;
    themeTake(w);
    works.push(w);
  }
  /* Third pass: fill remaining slots — prefer non–text-page rows; always enforce share + tier caps. */
  if (works.length < want) {
    var ordered = pool.slice();
    ordered.sort(function(a, b) {
      var sa = mosaicRowLikelyNonVisual(a) ? 1 : 0;
      var sb = mosaicRowLikelyNonVisual(b) ? 1 : 0;
      return sa - sb;
    });
    for (i = 0; i < ordered.length && works.length < want; i++) {
      w = ordered[i];
      if (themeOverCap(w)) continue;
      if (seriesBlocked(w)) continue;
      if (strictVisual && mosaicRowLikelyNonVisual(w)) continue;
      if (mosaicRowLikelyMap(w)) continue;
      if (workMatchesExclude(w, excludeSet)) continue;
      if (!rowHasImage(w)) continue;
      a = s.imageUrlFingerprint(w.downloadUrl || '');
      b = s.imageUrlFingerprint(w.thumbnailUrl || '');
      if ((a && seenFp[a]) || (b && seenFp[b])) continue;
      var src2 = w._slideshowFetcher || 'unknown';
      if (srcAtShareCap(srcCnt, src2, want)) continue;
      if ((srcCnt[src2] || 0) >= mosaicEffectiveSrcCap(src2, want)) continue;
      if (a) seenFp[a] = true;
      if (b && b !== a) seenFp[b] = true;
      seriesMark(w);
      srcCnt[src2] = (srcCnt[src2] || 0) + 1;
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
  var isClear = !!opts.mosaicClear;
  var mosaicDebug = !!opts.debug;
  var bypassInflight = isFresh || isClear;
  var excludeEffective = mergeBatchExcludeWithServerRecent(excludeClient, isFresh);
  var clientSlotRaw = Number(opts.slot);
  if (!Number.isFinite(clientSlotRaw)) clientSlotRaw = 0;
  var clientSlot = Math.max(0, Math.min(MOSAIC_MAX_CLIENT_SLOTS - 1, clientSlotRaw | 0));
  var streamWorkCb = typeof opts.onStreamWork === 'function' ? opts.onStreamWork : null;

  var waveSize = Math.min(mosaicBatchAllFetchers().length, Math.min(24, Math.max(16, Math.ceil(want * 0.58))));
  var perCallN = Math.max(9, Math.min(18, Math.ceil(want / Math.max(6, waveSize * 0.4)) + 2));
  var rowCapPerFetcher = Math.max(5, Math.min(16, Math.ceil((want * 0.9) / Math.max(8, waveSize))));

  var pool = [];
  var poolFetcherCnt = Object.create(null);
  var poolPerFetcherCap = Math.max(6, Math.ceil(want * 0.45));
  var poolHvMuseumCap = Math.max(1, Math.ceil(want / 12));
  var poolBookHeavyCap = isFresh
    ? Math.max(1, Math.ceil(want / 14))
    : Math.max(2, Math.ceil(want / 10));
  var themeSession =
    opts.themeSession != null && String(opts.themeSession).trim()
      ? String(opts.themeSession).trim().slice(0, 128)
      : '';
  if (isFresh) {
    mosaicInflightClearAll();
    if (isClear && themeSession) {
      mosaicGlobalUsedTermsClear();
      mosaicThemeSessionAdvance(themeSession, 2);
      mosaicWarmPurgeForFresh();
      mosaicWarmEvictMapRows();
    } else {
      mosaicGlobalUsedTermsClear();
      mosaicWarmPurgeForFresh();
    }
  }
  mosaicWarmEvictMapRows();
  mosaicGlobalUsedTermsPrune();
  var batchUsedTerms = Object.create(null);
  mosaicGlobalUsedTermsSeedInto(batchUsedTerms);
  var museumBookHeavyCap = isFresh ? 1 : 2;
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

  async function runWave(fetcherFns, timeoutOverrideMs, waveRunOpts) {
    waveRunOpts = waveRunOpts || {};
    var waveCap = timeoutOverrideMs != null && timeoutOverrideMs > 0 ? timeoutOverrideMs : MOSAIC_BATCH_SOURCE_TIMEOUT_MS;
    var fastOnly = fetcherFns.every(function(f) {
      return f === s.fetchWikimedia || f === s.fetchEuropeana;
    });
    var usedTermLower = batchUsedTerms;
    var perFetcherRowCount = Object.create(null);
    var bands = mosaicClientSlotBands(clientSlot, MOSAIC_MAX_CLIENT_SLOTS);
    var srBandLo = bands.srLo;
    var srBandHi = bands.srHi;
    var srSpan = srBandHi - srBandLo + 1;
    var euBandLo = bands.euLo;
    var euBandHi = bands.euHi;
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
      tm = mosaicPickBatchTerm(fn, tk, usedTermLower, isFresh, {
        themeSession: themeSession,
        segmentIdx: ix,
        segmentCount: fetcherFns.length,
      });
      lb = themeLabel(tk);
      meta.push({ themeKey: tk, term: tm, label: lb, fn: fn });
    }

    function pushRowsForMeta(wm, rows) {
      var fn2 = wm.fn;
      var fname = fn2 && fn2.name ? fn2.name : 'fetch';
      if (!Array.isArray(rows) || !rows.length) {
        /* Fetcher returned nothing — extend its zero streak so it drifts back in the ring. */
        if (fname !== 'fetchWikimedia' && fname !== 'fetchEuropeana') {
          _mosaicFetcherZeroStreaks[fname] = (_mosaicFetcherZeroStreaks[fname] || 0) + 1;
        }
        return;
      }
      var poolBefore = poolFetcherCnt[fname] || 0;
      mosaicShuffle(rows);
      var j;
      var row;
      for (j = 0; j < rows.length; j++) {
        row = rows[j];
        if (!rowHasImage(row)) continue;
        if (mosaicShouldSkipTextPageRow(row, pool.length, want, isFresh)) continue;
        if (mosaicRowLikelyMap(row, wm.themeKey)) continue;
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
        if (mosaicDebug) {
          console.log(
            '[mosaic] tile theme=' + wm.themeKey +
            ' term="' + String(wm.term || '').slice(0, 80) + '"' +
            ' src=' + fname + ' warm=0'
          );
        }
        pool.push(aw);
        if (streamWorkCb) {
          mosaicTryStreamWork(aw, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want);
        }
      }
      /* If this fetcher actually added rows to the pool, reset its zero streak. */
      if (fname !== 'fetchWikimedia' && fname !== 'fetchEuropeana') {
        if ((poolFetcherCnt[fname] || 0) > poolBefore) {
          _mosaicFetcherZeroStreaks[fname] = 0;
        } else {
          _mosaicFetcherZeroStreaks[fname] = (_mosaicFetcherZeroStreaks[fname] || 0) + 1;
        }
      }
    }

    var wavePromises = meta.map(function(wm, idx) {
      var fn3 = wm.fn;
      var callFn3 = (fn3 === s.fetchWikimedia) ? mosaicFetchWikimedia : fn3;
      var slotSr = srBandLo + ((waveSr + idx * 9973 + randBelow(997)) % srSpan);
      var slotEu = euBandLo + ((waveEu + idx * 10007 + randBelow(503)) % euSpan);
      var nAsk = perCallN;
      if (waveRunOpts.perCallN != null && waveRunOpts.perCallN > 0) {
        nAsk = waveRunOpts.perCallN;
      }
      if (want <= 12 && (fn3 === s.fetchWikimedia || fn3 === s.fetchEuropeana)) {
        nAsk = Math.min(10, want + 2);
      } else if (fastOnly && (fn3 === s.fetchWikimedia || fn3 === s.fetchEuropeana)) {
        nAsk = Math.min(55, Math.max(want + 12, 32));
      } else if (fn3 === s.fetchWikimedia || fn3 === s.fetchEuropeana) {
        nAsk = Math.min(28, (waveRunOpts.perCallN != null ? waveRunOpts.perCallN : perCallN) + 6);
      }
      var fname3 = fn3 && fn3.name ? fn3.name : '';
      var queryTerm = wm.term;
      if (fname3 !== 'fetchWikimedia' && fname3 !== 'fetchEuropeana') {
        queryTerm = mosaicQueryVariant(queryTerm, fname3);
      }
      return runSourceWithTimeout(callFn3, queryTerm, nAsk, waveCap, {
        sr: slotSr,
        eu: slotEu,
        signal: waveAbort.signal,
        mosaicClientSlot: clientSlot,
        mosaicPageBump: (clientSlot * 10007 + idx * 997 + randBelow(5000)) | 0,
        bypassInflight: bypassInflight,
        mosaicThemeKey: wm.themeKey || '',
      }).then(function(rows) {
        pushRowsForMeta(wm, rows);
        if (waveRunOpts.useAllSettled && mosaicMicroSpreadReady(pool, 0, want)) {
          try {
            waveAbort.abort();
          } catch (eAb2) {}
        } else if (!waveRunOpts.noWaveAbort && mosaicWaveShouldAbort(pool, want, fetcherFns.length)) {
          try {
            waveAbort.abort();
          } catch (eAb) {}
        }
      });
    });
    try {
      if (waveRunOpts.useAllSettled) {
        await Promise.allSettled(wavePromises);
      } else {
        await Promise.all(wavePromises);
      }
    } catch (eAll) {
      /* ignore */
    }
  }

  var seenFp = Object.create(null);
  var seenStreamFp = Object.create(null);
  var streamPerFetcherCnt = Object.create(null);
  var works = [];
  if (!opts._warmRefill) {
    var maxWarmTiles = 0;
    if (!isClear) {
      if (isFresh) {
        maxWarmTiles = want <= 12 ? 1 : Math.min(2, Math.floor(want * 0.08));
      } else {
        maxWarmTiles = want <= 12 ? 2 : Math.floor(want * 0.15);
      }
    }
    if (maxWarmTiles > 0) {
      mosaicWarmDrain(maxWarmTiles, excludeEffective, seenFp, works, true, want <= 12);
      if (mosaicDebug && works.length) {
        var _wi;
        for (_wi = 0; _wi < works.length; _wi++) {
          var _ww = works[_wi];
          console.log(
            '[mosaic] tile theme=' + (_ww._theme || '?') +
            ' term="' + String(_ww._slideshowTerm || '').slice(0, 80) + '"' +
            ' src=' + (_ww._slideshowFetcher || '?') + ' warm=1'
          );
        }
      }
      if (streamWorkCb && works.length) {
        mosaicStreamFilledWorks(works, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want);
      }
    }
  }
  if (works.length >= want) {
    works = mosaicFinalizeWorksOrder(works);
    if (want <= 12) works = mosaicDiversityTrim(works, want);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms, themeSession);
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
    return pickMuseumRingSlice(8, museumBookHeavyCap);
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

  function worksToSrcCnt(arr) {
    var sc = Object.create(null);
    var _wi;
    for (_wi = 0; _wi < arr.length; _wi++) {
      var _wf = arr[_wi]._slideshowFetcher || 'unknown';
      sc[_wf] = (sc[_wf] || 0) + 1;
    }
    return sc;
  }

  function pullFromPoolIntoWorks() {
    var need = want - works.length;
    if (need <= 0) return;
    more = fillWorksFromPool(pool, need, excludeEffective, seenFp, true, themeMarathon, worksToSrcCnt(works));
    mosaicStreamFilledWorks(more, streamWorkCb, seenStreamFp, streamPerFetcherCnt, want);
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }

  if (want <= 12) {
    poolPerFetcherCap = 2;
    poolHvMuseumCap = 1;
    var microParallelOpts = { perCallN: 3, useAllSettled: true };
    var microFetchers = [s.fetchWikimedia, s.fetchEuropeana].concat(pickMuseumRingSliceForSpread(4, 1));
    await runWave(microFetchers, MOSAIC_MICRO_PARALLEL_MS, microParallelOpts);
    pullFromPoolIntoWorks();
    if (works.length === 0) {
      await runWave(
        pickShuffledBatchFetchers(Math.min(5, waveSize)),
        MOSAIC_MICRO_RESCUE_MS,
        { noWaveAbort: true, perCallN: 2, useAllSettled: true }
      );
      pullFromPoolIntoWorks();
    }
    works = mosaicFinalizeWorksOrder(works);
    works = mosaicDiversityTrim(works, want);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms, themeSession);
    publishThemeProgress();
    if (!opts._warmRefill && pool.length) {
      var seenFpWarmMicro = Object.assign(Object.create(null), seenFp);
      mosaicSurplusToWarmPool(pool, seenFpWarmMicro, 12, true);
      scheduleWarmPoolRefill();
    }
    var _dMicro = Object.create(null);
    for (var _iM = 0; _iM < works.length; _iM++) {
      var _fM = works[_iM]._slideshowFetcher || '?';
      _dMicro[_fM] = (_dMicro[_fM] || 0) + 1;
    }
    console.log('[mosaic] micro n=' + want + ' slot=' + clientSlot + ' got=' + works.length + ' ' + JSON.stringify(_dMicro));
    return works;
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
  if (works.length >= Math.ceil(want * 0.75) && mosaicBatchEarlyReturnOk(works, want)) {
    works = mosaicFinalizeWorksOrder(works);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms, themeSession);
    publishThemeProgress();
    if (!opts._warmRefill && pool.length) {
      var seenFpWarmEarly = Object.assign(Object.create(null), seenFp);
      mosaicSurplusToWarmPool(pool, seenFpWarmEarly, 48, true);
      scheduleWarmPoolRefill();
    }
    console.log('[mosaic] n=' + want + ' got=' + works.length + ' early75');
    return works.slice(0, want);
  }
  if (mosaicBatchEarlyReturnOk(works, want)) {
    works = mosaicFinalizeWorksOrder(works);
    recordMosaicBatchReturnedWorks(works);
    mosaicGlobalUsedTermsSyncFrom(batchUsedTerms, themeSession);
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
  more = fillWorksFromPool(pool, want - works.length, excludeEffective, seenFp, true, themeMarathon, worksToSrcCnt(works));
  for (mi = 0; mi < more.length; mi++) works.push(more[mi]);

  if (works.length === 0) {
    await runWave(pickShuffledBatchFetchers(Math.min(8, waveSize)), null);
    more = fillWorksFromPool(pool, want - works.length, excludeEffective, seenFp, true, themeMarathon, worksToSrcCnt(works));
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  if (works.length === 0) {
    await runWave(pickShuffledBatchFetchers(Math.min(10, waveSize)), MOSAIC_BATCH_RESCUE_TIMEOUT_MS);
    more = fillWorksFromPool(pool, want - works.length, excludeEffective, seenFp, true, themeMarathon, worksToSrcCnt(works));
    for (mi = 0; mi < more.length; mi++) {
      works.push(more[mi]);
    }
  }
  works = mosaicFinalizeWorksOrder(works);
  works = mosaicDiversityTrim(works, want);
  recordMosaicBatchReturnedWorks(works);
  mosaicGlobalUsedTermsSyncFrom(batchUsedTerms, themeSession);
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
  mosaicTermLooksMapHeavy,
  mosaicRowLikelyMap,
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
  mosaicThemeSessionAdvance,
  mosaicMaxTilesPerTheme,
  mosaicDistinctThemeCount,
  mosaicWaveShouldAbort,
  mosaicStreamCapForFetcher,
  mosaicFetcherRingSortKey,
  fillWorksFromPool,
  mosaicBatchEarlyReturnOk,
  mosaicSrcShareCap,
  mosaicSrcShareCapForFetcher,
  mosaicDiversityTrim,
  mosaicDistinctThemeCountForFetcher,
  mosaicDeepMixCap,
  mosaicFetcherIsHeavyMuseum,
  pickMuseumForSlot,
  worksDistinctFetcherCount,
  mosaicBatchMinWant,
  mosaicBatchMinSources,
  MOSAIC_THEME_COUNT,
  MOSAIC_ACTIVE_THEME_COUNT,
  MOSAIC_BROAD_VISUAL_TERMS,
  MOSAIC_BROAD_DOCUMENTARY_TERMS,
  pickMuseumRingSlice,
  pickMuseumRingSliceForSpread,
  mosaicMicroSpreadReady,
  mosaicShuffle,
  mosaicAvoidAdjacentDupes,
  mosaicFinalizeWorksOrder,
  mosaicQueryVariant,
  MOSAIC_QUERY_SUFFIXES,
  MOSAIC_THEME_COOLDOWN_PCT,
};
