'use strict';

var SOURCE_LABELS = {
  fetchMet: 'Met Museum', fetchChicago: 'Art Institute', fetchCleveland: 'Cleveland',
  fetchHarvard: 'Harvard', fetchWellcome: 'Wellcome', fetchRijks: 'Rijksmuseum',
  fetchWikimedia: 'Wikimedia Commons', fetchMfa: 'MFA Boston', fetchDPLA: 'DPLA', fetchNGA: 'NGA',
  fetchEuropeana: 'Europeana', fetchWalters: 'Walters', fetchBHL: 'BHL',
  fetchFlickrCommons: 'Flickr', fetchSmithsonian: 'Smithsonian', fetchMIA: 'Minneapolis',
  fetchSMK: 'SMK Denmark', fetchDigitalNZ: 'Digital NZ', fetchTePapa: 'Te Papa',
  fetchScienceHistory: 'Sci. History',
  fetchPolona: 'Polona', fetchGallica: 'Gallica', fetchBSB: 'BSB Munich', fetchFinna: 'Finna',
  fetchRISD: 'RISD', fetchOpenverse: 'Openverse', fetchInternetArchive: 'Internet Archive',
  fetchHistorypin: 'Historypin', fetchBrooklyn: 'Brooklyn Museum', fetchNypl: 'NYPL', fetchVatican: 'Vatican Museums',
  fetchGetty: 'Getty Museum',
  fetchBritishMuseumGetty: 'British Museum (Getty)',
  fetchPrinceton: 'Princeton Art Museum',
  fetchFitzwilliam: 'Fitzwilliam Museum',
  fetchYale: 'Yale Library',
  fetchBodleian: 'Digital Bodleian',
  fetchNationalGalleryUk: 'National Gallery London',
  fetchTate: 'Tate (open data)',
  fetchNdlDigitalCollection: 'NDL Japan',
  fetchJapanSearch: 'Japan Search',
  // Same display label as fetchWikimedia — both hit Commons; category API is a different query path only.
  fetchWikimediaCategory: 'Wikimedia Commons',
  fetchCrossAsiaDllm: 'CrossAsia DLLM',
};

var RECORD_SOURCES_BY_FETCHER = {
  fetchMet: ['Metropolitan Museum'],
  fetchChicago: ['Art Institute of Chicago'],
  fetchCleveland: ['Cleveland Museum of Art'],
  fetchHarvard: ['German Collections (BSB)'],
  fetchWellcome: ['Wellcome Collection'],
  fetchRijks: ['Rijksmuseum'],
  fetchWikimedia: ['Wikimedia Commons'],
  fetchWikimediaCategory: ['Wikimedia Commons'],
  fetchMfa: ['Museum of Fine Arts, Boston'],
  fetchDPLA: ['Europeana (Nordic Heritage)'],
  fetchNGA: ['Europeana (European Heritage)'],
  fetchEuropeana: ['Europeana'],
  fetchWalters: ['Victoria & Albert Museum'],
  fetchBHL: ['Open Library'],
  fetchFlickrCommons: ['Flickr Commons'],
  fetchSmithsonian: ['Smithsonian', 'Europeana (Benelux Heritage)'],
  fetchMIA: ['Minneapolis Institute of Art'],
  fetchSMK: ['SMK (National Gallery of Denmark)'],
  fetchDigitalNZ: ['German Collections (BSB)', 'Rijksmuseum'],
  fetchTePapa: ['Te Papa Tongarewa'],
  fetchScienceHistory: ['Victoria & Albert Museum (Science)'],
  fetchPolona: ['Polona (National Library of Poland)'],
  fetchGallica: ['Gallica (BnF)'],
  fetchBSB: ['German Collections (BSB)'],
  fetchFinna: ['Finna (Finnish Heritage)'],
  fetchRISD: ['Europeana (Central European Heritage)'],
  fetchOpenverse: null,
  fetchInternetArchive: ['Internet Archive'],
  fetchHistorypin: ['Historypin'],
  fetchBrooklyn: ['Brooklyn Museum'],
  fetchNypl: ['NYPL Digital Collections'],
  fetchVatican: ['Vatican Museums'],
  fetchGetty: ['J. Paul Getty Museum'],
  fetchBritishMuseumGetty: ['British Museum (via Getty)'],
  fetchPrinceton: ['Princeton University Art Museum'],
  fetchFitzwilliam: ['Fitzwilliam Museum'],
  fetchYale: ['Yale University Library'],
  fetchBodleian: ['Digital Bodleian'],
  fetchNationalGalleryUk: ['National Gallery, London'],
  fetchTate: ['Tate collection (open data)'],
  fetchNdlDigitalCollection: ['National Diet Library (Digital Collection)'],
  fetchJapanSearch: ['Japan Search'],
  fetchCrossAsiaDllm: ['CrossAsia DLLM (Lao Manuscripts)'],
};

var BACKEND_FAMILY_BY_FETCHER = {
  fetchMet: 'met',
  fetchChicago: 'chicago',
  fetchCleveland: 'cleveland',
  fetchHarvard: 'europeana',
  fetchWellcome: 'wellcome',
  fetchRijks: 'rijks',
  fetchWikimedia: 'wikimedia',
  fetchWikimediaCategory: 'wikimedia',
  fetchMfa: 'wikimedia',
  fetchDPLA: 'europeana',
  fetchNGA: 'europeana',
  fetchEuropeana: 'europeana',
  fetchWalters: 'vam',
  fetchBHL: 'openlibrary',
  fetchFlickrCommons: 'flickr',
  fetchSmithsonian: 'smithsonian',
  fetchMIA: 'mia',
  fetchSMK: 'smk',
  fetchDigitalNZ: 'europeana',
  fetchTePapa: 'tepapa',
  fetchScienceHistory: 'vam',
  fetchPolona: 'polona',
  fetchGallica: 'gallica',
  fetchBSB: 'europeana',
  fetchFinna: 'finna',
  fetchRISD: 'europeana',
  fetchOpenverse: 'europeana',
  fetchInternetArchive: 'internetarchive',
  fetchHistorypin: 'historypin',
  fetchBrooklyn: 'brooklyn',
  fetchNypl: 'nypl',
  fetchVatican: 'vatican',
  fetchGetty: 'getty',
  fetchBritishMuseumGetty: 'getty',
  fetchPrinceton: 'princeton',
  fetchFitzwilliam: 'fitzwilliam',
  fetchYale: 'yale',
  fetchBodleian: 'bodleian',
  fetchNationalGalleryUk: 'nationalgallery',
  fetchTate: 'tate',
  fetchNdlDigitalCollection: 'ndl',
  fetchJapanSearch: 'jpsearch',
  fetchCrossAsiaDllm: 'crossasia',
};

function backendFamilyForFetcher(fetcherOrName) {
  var name = typeof fetcherOrName === 'string'
    ? fetcherOrName
    : (fetcherOrName && fetcherOrName.name);
  return name ? (BACKEND_FAMILY_BY_FETCHER[name] || name) : null;
}

function fetchersInBackendFamily(fetchers, family) {
  if (!family || !fetchers || !fetchers.length) return [];
  var out = [];
  for (var i = 0; i < fetchers.length; i++) {
    var fn = fetchers[i];
    if (!fn || !fn.name) continue;
    if (backendFamilyForFetcher(fn.name) === family) out.push(fn);
  }
  return out;
}

function recordSourceMatchesFetcher(fetcherFn, sourceStr) {
  var name = fetcherFn && fetcherFn.name;
  if (!name || !sourceStr) return false;
  if (name === 'fetchOpenverse') return /^Europeana \(/.test(sourceStr);
  var list = RECORD_SOURCES_BY_FETCHER[name];
  if (!list) return false;
  return list.indexOf(sourceStr) !== -1;
}

/** Single UI line for Commons — keyword vs category APIs only differ by query shape, not collection. */
function sourceLabelFor(fn_) {
  var nm = fn_ && fn_.name;
  if (nm === 'fetchWikimedia' || nm === 'fetchWikimediaCategory') return 'Wikimedia Commons';
  if (nm === 'fetchMfa') return 'MFA Boston';
  return SOURCE_LABELS[nm] || (nm ? String(nm).replace(/^fetch/, '') : '');
}

/**
 * Sum pool rows by fetcher display label using `w._fetcherName` (set when a row enters the pool).
 * Rows without `_fetcherName` fall back to a best-effort map from `w.source` (ambiguous for shared labels).
 */
function rowCountsByFetcherLabel(buckets) {
  var out = Object.create(null);
  if (!buckets) return out;
  Object.keys(buckets).forEach(function(srcKey) {
    var arr = buckets[srcKey] || [];
    for (var i = 0; i < arr.length; i++) {
      var w = arr[i];
      if (!w) continue;
      var fnName = w._fetcherName;
      var label;
      if (fnName && SOURCE_LABELS[fnName]) label = SOURCE_LABELS[fnName];
      else if (fnName) label = String(fnName).replace(/^fetch/, '');
      else {
        label = inferFetcherLabelFromRecordSource(srcKey);
        if (!label) label = 'Unknown';
      }
      out[label] = (out[label] || 0) + 1;
    }
  });
  return out;
}

/** One row per record `w.source` (bucket key). Keyword vs category Wikimedia both land in Wikimedia Commons. */
function rowCountsByRecordSource(buckets) {
  var out = Object.create(null);
  if (!buckets) return out;
  Object.keys(buckets).forEach(function(srcKey) {
    var arr = buckets[srcKey] || [];
    var n = 0;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i]) n++;
    }
    if (n > 0) out[srcKey] = n;
  });
  return out;
}

/** Union of `RECORD_SOURCES_BY_FETCHER` lists for the fetchers in this run (Openverse has no fixed list). */
function recordSourcesExpectedFromQueryList(sourcesToQuery) {
  var seen = Object.create(null);
  var out = [];
  (sourcesToQuery || []).forEach(function(fn) {
    if (!fn || !fn.name) return;
    var list = RECORD_SOURCES_BY_FETCHER[fn.name];
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s && !seen[s]) {
        seen[s] = true;
        out.push(s);
      }
    }
  });
  return out;
}

function inferFetcherLabelFromRecordSource(srcKey) {
  if (!srcKey) return null;
  if (/^Europeana \(/.test(srcKey)) return SOURCE_LABELS.fetchOpenverse || 'Openverse';
  for (var fnName in RECORD_SOURCES_BY_FETCHER) {
    if (!Object.prototype.hasOwnProperty.call(RECORD_SOURCES_BY_FETCHER, fnName)) continue;
    var list = RECORD_SOURCES_BY_FETCHER[fnName];
    if (!list || !list.length) continue;
    if (list.indexOf(srcKey) !== -1) return SOURCE_LABELS[fnName] || fnName.replace(/^fetch/, '');
  }
  return null;
}

/**
 * Collapse legacy/short bucket keys and per-fetcher labels into one progress chip per collection.
 * (e.g. "Wikimedia" + "Wikimedia Cat." → "Wikimedia Commons".)
 */
function normalizeProgressCollectionKey(k) {
  if (k == null || k === '') return k;
  var s = String(k).trim();
  var low = s.toLowerCase();
  if (low === 'wikimedia' || low === 'wikimedia commons') return 'Wikimedia Commons';
  if (/^wikimedia\s*cat/i.test(s)) return 'Wikimedia Commons';
  if (low === 'wikimediacategory') return 'Wikimedia Commons';
  if (low.indexOf('wikimedia') === 0 && low.indexOf('commons') !== -1) return 'Wikimedia Commons';
  return s;
}

/**
 * Progress bar: counts by **record source** (bucket key = `w.source`), not by API fetcher.
 * Wikimedia keyword + category both contribute to `Wikimedia Commons` only.
 * Seeds 0 for collection names this run may fill; adds any bucket keys with rows (e.g. Openverse → Europeana (…)).
 */
function mergedSourceCountsForProgress(buckets, sourcesToQuery, opts) {
  opts = opts || {};
  var byBucket = rowCountsByRecordSource(buckets);
  var tall = Object.create(null);
  Object.keys(byBucket).forEach(function(k) {
    var nk = normalizeProgressCollectionKey(k);
    tall[nk] = (tall[nk] || 0) + byBucket[k];
  });
  var merged = Object.create(null);
  recordSourcesExpectedFromQueryList(sourcesToQuery).forEach(function(s) {
    var nk = normalizeProgressCollectionKey(s);
    merged[nk] = tall[nk] || 0;
  });
  Object.keys(tall).forEach(function(k) {
    if (merged[k] === undefined) merged[k] = tall[k];
  });
  return merged;
}

/**
 * Per-search rotating source rings for multi-archive theme×fetcher scheduling (doSearch).
 * @param {object} o
 * @param {function(Array): void} o.shuffle — mutates array in place
 * @param {string[]} o.keys — theme keys for this run
 * @param {unknown[]} o.sourcesToQuery — fetcher fns
 * @param {boolean} o.singleArchive
 * @param {boolean} o.bulkRecallMode
 * @param {boolean} o.sectionQuick
 * @param {boolean} o.microFocus
 * @param {number} o.srcsPerTheme — SRCS_PER_THEME from search-config
 * @param {function(): object} o.getBuckets — pool.buckets
 * @param {function((unknown)): boolean} [o.hasFetcherContribution] — true when this fetcher actually added rows this run
 * @param {function((unknown)): boolean} [o.shouldOmitFetcher] — if set, fetchers omitted from theme rings (dry streak) until this returns false
 */
/**
 * True when the active theme list includes at least one PACIFIC & OCEANIA row theme
 * (used to float Te Papa toward the front — NZ/Pacific coverage matches these searches).
 */
function sectionHasPacificOceaniaThemes(themeKeys, THEMES) {
  if (!themeKeys || !themeKeys.length || !THEMES) return false;
  var i;
  for (i = 0; i < themeKeys.length; i++) {
    var t = THEMES[themeKeys[i]];
    if (t && String(t.group || '') === 'PACIFIC & OCEANIA') return true;
  }
  return false;
}

function createThemeSourceRing(o) {
  var shuffle = o.shuffle;
  var keys = o.keys;
  var sourcesToQuery = o.sourcesToQuery;
  var singleArchive = o.singleArchive;
  var bulkRecallMode = o.bulkRecallMode;
  var sectionQuick = o.sectionQuick;
  var microFocus = o.microFocus;
  var SRCS_PER_THEME = o.srcsPerTheme;
  var getBuckets = o.getBuckets;
  var hasFetcherContribution = o.hasFetcherContribution;
  var shouldOmitFetcher = o.shouldOmitFetcher;
  var pinTePapaFirst = !!o.pinTePapaFirst;

  function filterOmitted(arr) {
    if (!shouldOmitFetcher || !arr || !arr.length) return arr;
    var filtered = [];
    for (var i = 0; i < arr.length; i++) {
      var fn = arr[i];
      if (!fn || !shouldOmitFetcher(fn)) filtered.push(fn);
    }
    return filtered.length ? filtered : arr;
  }

  var themeSourceOffsetOnce = Object.create(null);
  var bulkThemeRotateSalt = 0;
  if (bulkRecallMode && !singleArchive && sourcesToQuery.length) {
    bulkThemeRotateSalt = Math.floor(Math.random() * sourcesToQuery.length);
  }

  var rotSources = sourcesToQuery.slice();
  shuffle(rotSources);

  function pinInternetArchiveLastOn(arr) {
    if ((!sectionQuick && !microFocus) || singleArchive || !arr || !arr.length) return;
    var ix = -1;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].name === 'fetchInternetArchive') {
        ix = i;
        break;
      }
    }
    if (ix >= 0 && ix < arr.length - 1) {
      var ia = arr.splice(ix, 1)[0];
      arr.push(ia);
    }
  }

  function pinInternetArchiveLast() {
    pinInternetArchiveLastOn(rotSources);
  }

  function pinTePapaFirstOn(arr) {
    if (!pinTePapaFirst || !arr || !arr.length) return;
    var ix = -1;
    for (var pi = 0; pi < arr.length; pi++) {
      if (arr[pi] && arr[pi].name === 'fetchTePapa') {
        ix = pi;
        break;
      }
    }
    if (ix > 0) {
      var tp = arr.splice(ix, 1)[0];
      arr.unshift(tp);
    }
  }

  function reshuffleRotSources() {
    rotSources = sourcesToQuery.slice();
    shuffle(rotSources);
    pinTePapaFirstOn(rotSources);
    pinInternetArchiveLast();
  }

  function sourcesForTheme(k) {
    var base = rotSources.length ? rotSources : sourcesToQuery;
    if (bulkRecallMode && !singleArchive) {
      var allB = base.slice();
      var nB = allB.length || 1;
      var ix = keys.indexOf(k);
      if (ix < 0) ix = 0;
      var ob = (ix + bulkThemeRotateSalt) % nB;
      return filterOmitted(allB.slice(ob).concat(allB.slice(0, ob)));
    }
    if (SRCS_PER_THEME >= base.length) return filterOmitted(base);
    var allSrcs = base.slice();
    if (themeSourceOffsetOnce[k] == null) {
      themeSourceOffsetOnce[k] = Math.floor(Math.random() * allSrcs.length);
    }
    var offset = themeSourceOffsetOnce[k];
    var rotated = allSrcs.slice(offset).concat(allSrcs.slice(0, offset));
    return filterOmitted(rotated.slice(0, SRCS_PER_THEME));
  }

  function fetcherHasAnyBucket(fn) {
    if (hasFetcherContribution) return !!hasFetcherContribution(fn);
    var buckets = getBuckets();
    var name = fn && fn.name;
    if (!name) return false;
    if (name === 'fetchOpenverse') {
      return Object.keys(buckets).some(function(k) { return /^Europeana \(/.test(k) && buckets[k].length; });
    }
    var list = RECORD_SOURCES_BY_FETCHER[name];
    if (!list || !list.length) return false;
    return list.some(function(label) { return buckets[label] && buckets[label].length > 0; });
  }

  function sourcesForThemeZeroBucketFirst(k) {
    var ord = sourcesForTheme(k);
    var z = [];
    var nz = [];
    for (var i = 0; i < ord.length; i++) {
      if (fetcherHasAnyBucket(ord[i])) nz.push(ord[i]);
      else z.push(ord[i]);
    }
    return z.concat(nz);
  }

  pinTePapaFirstOn(rotSources);
  pinInternetArchiveLast();

  return {
    reshuffleRotSources: reshuffleRotSources,
    pinInternetArchiveLastOn: pinInternetArchiveLastOn,
    pinInternetArchiveLast: pinInternetArchiveLast,
    sourcesForTheme: sourcesForTheme,
    sourcesForThemeZeroBucketFirst: sourcesForThemeZeroBucketFirst,
    fetcherHasAnyBucket: fetcherHasAnyBucket,
  };
}

module.exports = {
  SOURCE_LABELS,
  RECORD_SOURCES_BY_FETCHER,
  BACKEND_FAMILY_BY_FETCHER,
  backendFamilyForFetcher,
  fetchersInBackendFamily,
  recordSourceMatchesFetcher,
  sourceLabelFor,
  rowCountsByFetcherLabel,
  rowCountsByRecordSource,
  recordSourcesExpectedFromQueryList,
  mergedSourceCountsForProgress,
  normalizeProgressCollectionKey,
  createThemeSourceRing,
  sectionHasPacificOceaniaThemes,
};
