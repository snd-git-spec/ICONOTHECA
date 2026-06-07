'use strict';
const { THEMES, MUST_MATCH, WIKIMEDIA_CATEGORIES } = require('../config/themes');
/** Bump on process restart; used to verify code version in debug JSON. */
const SEARCH_BUILD_ID = Date.now();
const {
  shuffle, cleanUrl, imageUrlFingerprint,
  fetchMet, fetchChicago, fetchCleveland, fetchHarvard, fetchWellcome, fetchRijks,
  fetchWikimedia, fetchWikimediaCategory, fetchMfa, fetchDPLA, fetchNGA, fetchEuropeana,
  fetchWalters, fetchBHL, fetchFlickrCommons, fetchSmithsonian, fetchMIA, fetchSMK,
  fetchDigitalNZ, fetchScienceHistory, fetchPolona, fetchGallica, fetchTePapa, fetchBSB, fetchFinna,
  fetchRISD, fetchOpenverse, fetchInternetArchive, fetchHistorypin, fetchBrooklyn, fetchNypl, fetchVatican, fetchPrinceton, fetchFitzwilliam, fetchGetty, fetchBritishMuseumGetty, fetchYale, fetchBodleian,
  fetchNationalGalleryUk, fetchTate, fetchHeidelberg, fetchMDS,
  fetchNdlDigitalCollection, fetchJapanSearch,
  fetchCrossAsiaDllm,
  setBulkDesperateRelax,
  setApiDebugSink, clearApiDebugSink, setSearchAbortSignal
} = require('../sources');
const { buildSearchConfig } = require('./search-config');
const { withConcurrency } = require('./orchestration/concurrency');
const { TermSampler } = require('./terms/sampler');
const {
  RECORD_SOURCES_BY_FETCHER,
  backendFamilyForFetcher,
  fetchersInBackendFamily,
  sourceLabelFor,
  mergedSourceCountsForProgress,
  createThemeSourceRing,
} = require('./orchestration/source-selector');
const { createSearchProgress } = require('./diagnostics/progress');
const { createMakeTask } = require('./orchestration/task-factory');
const { BucketPool } = require('./pool/bucket-pool');
const { PoolAssembler } = require('./pool/assembler');
const noiseGuardStats = require('./relevance/noise-guard-stats');
const { SearchBudget } = require('./orchestration/budget');
const { runMandatoryStragglerWaves } = require('./phases/saturation/wave');
const { runSaturationPreCatPhases } = require('./phases/saturation/pre-cat');
const { runSaturationPostCatPhases } = require('./phases/saturation/post-cat');
const { runSeedPhase, runFillPhase, runTopUpPhase } = require('./phases/search-phase-plan');
const { summarizeApiHttpTrace, refineIncompleteReason } = require('./diagnostics/search-run-diagnostics');

// ── Per-query hard time cap ───────────────────────────────────────────────────
function timedQuery(fn, args, capMs) {
  return new Promise(function(resolve) {
    var timer = setTimeout(function(){ resolve([]); }, capMs);
    fn.apply(null, args)
      .then(function(r){ clearTimeout(timer); resolve(Array.isArray(r) ? r : []); })
      .catch(function(){ clearTimeout(timer); resolve([]); });
  });
}

// ── doSearch ──────────────────────────────────────────────────────────────────
async function doSearch({ themes: keys, count, source: src, onProgress, onPartial, onGridReady, traceApi: traceApiOpt, recentUrlKeys: recentUrlKeysOpt, searchSeq: searchSeqOpt, signal: externalSignal, continuation: continuationOpt }) {
  var sampler = new TermSampler({ shuffle: shuffle, keys: keys });
  sampler.reset();
  count = Math.max(1, Math.min(888, parseInt(count, 10) || 24));
  var srcRaw = (src == null || src === '') ? 'all' : String(src).trim();
  if (srcRaw.toLowerCase() === 'all') srcRaw = 'all';
  if (!keys || !keys.length) {
    return { results: [], sources: {}, requestedCount: count, complete: false, themeCount: 0, archivesQueried: 0, sourceParam: srcRaw };
  }

  noiseGuardStats.reset();
  var runSalt = ((Date.now() & 0xffffffff) ^ (Math.random() * 0x100000000 | 0)) >>> 0;
  var seqRaw = searchSeqOpt;
  if (Array.isArray(seqRaw)) seqRaw = seqRaw[seqRaw.length - 1];
  var seqNum = parseInt(seqRaw == null ? '' : String(seqRaw), 10);
  if (seqNum > 0 && seqNum < 0x7fffffff) {
    runSalt = (runSalt ^ (seqNum * 0x9e3779b9) ^ (seqNum << 16)) >>> 0;
  }
  var recentUrlSet = null;
  if (recentUrlKeysOpt instanceof Set && recentUrlKeysOpt.size) {
    recentUrlSet = recentUrlKeysOpt;
  } else if (Array.isArray(recentUrlKeysOpt) && recentUrlKeysOpt.length) {
    recentUrlSet = new Set(recentUrlKeysOpt.filter(Boolean));
  }
  var continuation = !!continuationOpt || !!(recentUrlSet && recentUrlSet.size >= 8);

  /** Per (themeKey, term, fetcher) outcomes for tuning term lists — in-memory for this search only. */
  var termQueryStats = Object.create(null);
  function recordTermQueryOutcome(themeKey, termStr, fetcherName, added, ingestMeta) {
    if (!fetcherName || themeKey == null || themeKey === '') return;
    var t = termStr != null ? String(termStr).trim().slice(0, 200) : '';
    var key = themeKey + '\0' + t + '\0' + fetcherName;
    if (!termQueryStats[key]) {
      termQueryStats[key] = { themeKey: themeKey, term: t, fetcher: fetcherName, attempts: 0, nonEmpty: 0 };
    }
    var row = termQueryStats[key];
    row.attempts++;
    var rr = ingestMeta && typeof ingestMeta.rawRows === 'number' ? ingestMeta.rawRows : null;
    if (added > 0 || (rr != null && rr > 0)) row.nonEmpty++;
  }
  function summarizeTermQueryStats() {
    var arr = [];
    for (var k in termQueryStats) {
      var o = termQueryStats[k];
      if (o.attempts < 1) continue;
      var rate = o.nonEmpty / o.attempts;
      arr.push({
        themeKey: o.themeKey,
        term: o.term,
        fetcher: o.fetcher,
        attempts: o.attempts,
        nonEmpty: o.nonEmpty,
        rate: Math.round(rate * 1000) / 1000,
      });
    }
    arr.sort(function(a, b) {
      var ra = a.nonEmpty / Math.max(1, a.attempts);
      var rb = b.nonEmpty / Math.max(1, b.attempts);
      if (ra !== rb) return ra - rb;
      return b.attempts - a.attempts;
    });
    return { trackedQueries: arr.length, lowestYield: arr.slice(0, 120) };
  }

  /** Fetcher cooldowns (ms since epoch) keyed by fn.name. */
  var fetcherCooldownUntil = Object.create(null);
  /** Schedule omit (set in apiDebugSink for 403 session-dead hosts). Declared early for sink + omitBackendFamily. */
  var fetcherScheduleOmit = Object.create(null);
  function applyCooldownToFetcher(fetcherName, untilMs) {
    if (!fetcherName || !untilMs) return;
    fetcherCooldownUntil[fetcherName] = Math.max(fetcherCooldownUntil[fetcherName] || 0, untilMs);
  }
  function applyCooldownToBackendFamily(fetcherName, untilMs) {
    var family = backendFamilyForFetcher(fetcherName);
    var members = fetchersInBackendFamily(ALL_SOURCES, family);
    if (!members.length && fetcherName) members = [{ name: fetcherName }];
    members.forEach(function(fn) {
      if (!fn || !fn.name) return;
      fetcherCooldownUntil[fn.name] = Math.max(fetcherCooldownUntil[fn.name] || 0, untilMs);
    });
  }
  function omitBackendFamily(fetcherName) {
    var family = backendFamilyForFetcher(fetcherName);
    var members = fetchersInBackendFamily(ALL_SOURCES, family);
    if (!members.length && fetcherName) members = [{ name: fetcherName }];
    members.forEach(function(fn) {
      if (!fn || !fn.name) return;
      fetcherScheduleOmit[fn.name] = true;
    });
  }
  var traceApi = traceApiOpt === true || (typeof process !== 'undefined' && process.env && process.env.ICONOTHICA_API_TRACE === '1');
  var apiHttpTrace = [];
  /** Always-on HTTP status tallies for debug JSON (independent of traceApi rolling buffer). */
  var apiHttpStatusAggregate = { byStatus: Object.create(null), byHost: Object.create(null) };
  // Always listen for API status codes so we can back off on 429/403 even when not tracing.
  // Only retain a rolling trace when explicitly enabled.
    clearApiDebugSink();
    setApiDebugSink(function(ev) {
    if (!ev) return;
    if (ev.status != null) {
      var st = String(ev.status);
      apiHttpStatusAggregate.byStatus[st] = (apiHttpStatusAggregate.byStatus[st] || 0) + 1;
      var h = ev.host || '_';
      if (typeof h === 'string' && h.length > 96) h = h.slice(0, 96);
      if (!apiHttpStatusAggregate.byHost[h]) apiHttpStatusAggregate.byHost[h] = Object.create(null);
      apiHttpStatusAggregate.byHost[h][st] = (apiHttpStatusAggregate.byHost[h][st] || 0) + 1;
    }
    if (traceApi) {
      if (apiHttpTrace.length >= 150) apiHttpTrace.shift();
      apiHttpTrace.push(ev);
    }
    var now = Date.now();
    // Host→fetcher cooldown mapping: keep the run moving when a source is rate-limited/forbidden.
    // (We still preserve relevance/variety; this only affects scheduling volume.)
    var HOST_TO_FETCHER = {
      'api.si.edu': 'fetchSmithsonian',
      'api.artic.edu': 'fetchChicago',
      'commons.wikimedia.org': 'fetchWikimedia',
      'collectionapi.metmuseum.org': 'fetchMet',
      'api.wellcomecollection.org': 'fetchWellcome',
      'openaccess-api.clevelandart.org': 'fetchCleveland',
      'api.smk.dk': 'fetchSMK',
      'search.artsmia.org': 'fetchMIA',
      'api.europeana.eu': 'fetchEuropeana',
      'archive.org': 'fetchInternetArchive',
      'api.finna.fi': 'fetchFinna',
      'www.rijksmuseum.nl': 'fetchRijks',
      'api.repo.nypl.org': 'fetchNypl',
      'www.historypin.org': 'fetchHistorypin',
      'catalogo.museivaticani.va': 'fetchVatican',
      'digital.bodleian.ox.ac.uk': 'fetchBodleian',
      'iiif.bodleian.ox.ac.uk': 'fetchBodleian',
      'digi.ub.uni-heidelberg.de': 'fetchHeidelberg',
      'mds-data.ciim.k-int.com': 'fetchMDS',
      'data.getty.edu': 'fetchGetty',
      'collections.library.yale.edu': 'fetchYale',
      'data.artmuseum.princeton.edu': 'fetchPrinceton',
      'data.fitzmuseum.cam.ac.uk': 'fetchFitzwilliam',
      'www.brooklynmuseum.org': 'fetchBrooklyn',
      'data.ng.ac.uk': 'fetchNationalGalleryUk',
      'media.ng-london.org.uk': 'fetchNationalGalleryUk',
      'raw.githubusercontent.com': 'fetchTate',
      'media.tate.org.uk': 'fetchTate',
      'dl.ndl.go.jp': 'fetchNdlDigitalCollection',
      'lab.ndl.go.jp': 'fetchNdlDigitalCollection',
      'jpsearch.go.jp': 'fetchJapanSearch',
    };
    var fnName = ev.host && HOST_TO_FETCHER[ev.host] ? HOST_TO_FETCHER[ev.host] : null;
    if (fnName && (ev.status === 429 || ev.status === 403 || ev.status === 400 || ev.status === 422 || ev.status >= 500)) {
      var cdMs = 0;
      if (ev.status === 429) {
        // Longer backs-off for hosts that were burning section-wide runs (see search-debug 429 tallies).
        if (h === 'commons.wikimedia.org') {
          cdMs = 240000;
        } else if (h === 'api.si.edu') {
          cdMs = 120000;
        } else {
          cdMs = 90000;
        }
        applyCooldownToBackendFamily(fnName, now + cdMs);
      } else if (ev.status === 403) {
        cdMs = 15 * 60000;
        applyCooldownToBackendFamily(fnName, now + cdMs);
        // Cloudflare often rejects server-side IIIF/API for Chicago for the whole session — stop rotating.
        if (h === 'api.artic.edu') fetcherScheduleOmit['fetchChicago'] = true;
      } else if (ev.status === 400 || ev.status === 422) {
        // Query/validation errors should only cool the specific fetcher, not every sibling on the
        // same backend family. Family-wide cooldown here was collapsing fewMultiWide runs to 0-1 rows.
        cdMs = 90000;
        applyCooldownToFetcher(fnName, now + cdMs);
      } else if (ev.status >= 500) {
        cdMs = 2 * 60000;
        applyCooldownToBackendFamily(fnName, now + cdMs);
      }
    }
  });

  var ALL_SOURCES = [
    fetchMet, fetchOpenverse, fetchInternetArchive, fetchFinna, fetchRISD,
    fetchChicago, fetchCleveland, fetchHarvard, fetchWellcome, fetchRijks,
    fetchWikimedia, fetchMfa, fetchDPLA, fetchNGA, fetchEuropeana, fetchWalters,
    fetchFlickrCommons, fetchSmithsonian, fetchMIA, fetchSMK, fetchDigitalNZ,
    fetchScienceHistory, fetchPolona, fetchGallica, fetchTePapa, fetchBSB, fetchBHL,
    fetchHistorypin, fetchBrooklyn, fetchNypl, fetchVatican, fetchPrinceton, fetchGetty, fetchBritishMuseumGetty, fetchYale, fetchBodleian,
    fetchNationalGalleryUk, fetchTate, fetchHeidelberg, fetchMDS, fetchFitzwilliam,
    fetchNdlDigitalCollection, fetchJapanSearch,
    fetchCrossAsiaDllm,
  ];
  shuffle(ALL_SOURCES);
  // After shuffle, pull “fast” sources to the front in this order:
  // 1) Native / direct museum & library APIs (Getty, IIIF institutions, aggregators with their own backends)
  // 2) Heavier broad crawls (Internet Archive)
  // 3) Europeana-backed stand-ins (retired native APIs — same aggregator, keep distinct labels)
  // 4) Europeana/Openverse also appear early so few-multi fast-first staging is not Flickr-dominated.
  var FAST_SOURCE_ORDER = [
    // Put proven high-yield museum APIs earlier to guarantee fast first thumbnails,
    // especially for civilisation themes (Andean/Mesoamerican) where Princeton/Getty/Cleveland
    // often return many objects quickly, while photo/library backends can be slow + noisy.
    fetchMet, fetchWikimedia, fetchMfa, fetchCleveland, fetchPrinceton, fetchGetty, fetchMIA, fetchChicago,
    // Major aggregators + Wellcome before Flickr so few-multi "fast-first" staging (first ~16) is not Flickr-only.
    fetchEuropeana, fetchOpenverse, fetchWellcome,
    fetchFlickrCommons, fetchHistorypin, fetchSMK, fetchPolona,
    fetchSmithsonian, fetchWalters, fetchBHL, fetchFinna, fetchGallica, fetchTePapa,
    fetchScienceHistory, fetchBrooklyn, fetchNypl, fetchVatican,
    fetchBritishMuseumGetty, fetchYale, fetchBodleian, fetchNationalGalleryUk, fetchTate, fetchHeidelberg, fetchMDS,
    fetchFitzwilliam,
    fetchNdlDigitalCollection, fetchJapanSearch,
    fetchInternetArchive,
    fetchRijks, fetchNGA, fetchDPLA, fetchHarvard, fetchDigitalNZ, fetchRISD, fetchBSB, fetchCrossAsiaDllm
  ];
  (function reorderFastFirst() {
    var rest = ALL_SOURCES.slice();
    var ordered = [];
    FAST_SOURCE_ORDER.forEach(function(f) {
      var ix = rest.indexOf(f);
      if (ix >= 0) ordered.push(rest.splice(ix, 1)[0]);
    });
    ALL_SOURCES = ordered.concat(rest);
  })();

  var SOURCE_MAP = {
    met: fetchMet, openverse: fetchOpenverse, archive: fetchInternetArchive,
    finna: fetchFinna, risd: fetchRISD, chicago: fetchChicago,
    cleveland: fetchCleveland, harvard: fetchHarvard, wellcome: fetchWellcome,
    rijks: fetchRijks, wikimedia: fetchWikimedia, mfa: fetchMfa, dpla: fetchDPLA,
    nga: fetchNGA, europeana: fetchEuropeana, walters: fetchWalters,
    flickr: fetchFlickrCommons, smithsonian: fetchSmithsonian, mia: fetchMIA,
    smk: fetchSMK, digitalnz: fetchDigitalNZ, tepapa: fetchTePapa, sciencehistory: fetchScienceHistory,
    polona: fetchPolona, gallica: fetchGallica, bsb: fetchBSB, bhl: fetchBHL,
    historypin: fetchHistorypin, brooklyn: fetchBrooklyn, nypl: fetchNypl, vatican: fetchVatican, princeton: fetchPrinceton, getty: fetchGetty, britishmuseum: fetchBritishMuseumGetty, yale: fetchYale, bodleian: fetchBodleian,
    nationalgallery: fetchNationalGalleryUk, tate: fetchTate,
    heidelberg: fetchHeidelberg,
    mds: fetchMDS,
    fitzwilliam: fetchFitzwilliam,
    ndl: fetchNdlDigitalCollection,
    jpsearch: fetchJapanSearch,
    dllm: fetchCrossAsiaDllm,
  };

  var sourcesToQuery;
  if (!srcRaw || srcRaw === 'all') {
    sourcesToQuery = ALL_SOURCES;
  } else {
    var srcParts = srcRaw.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    var picked = [];
    var srcSeen = {};
    var explicitRequested = srcParts.filter(function(k) {
      return k && String(k).toLowerCase() !== 'all';
    });
    explicitRequested.forEach(function(k) {
      var kn = String(k).toLowerCase();
      if (SOURCE_MAP[kn] && !srcSeen[kn]) {
        srcSeen[kn] = true;
        picked.push(SOURCE_MAP[kn]);
      }
    });
    if (explicitRequested.length > 0 && picked.length === 0) {
      return {
        results: [],
        sources: {},
        requestedCount: count,
        complete: false,
        themeCount: keys.length,
        archivesQueried: 0,
        sourceParam: srcRaw,
        incompleteReason: 'unknown_source',
      };
    }
    sourcesToQuery = picked.length ? picked : ALL_SOURCES;
  }

  // Theme-specific source curation for ultraFocus (single theme, all archives).
  // Some library/catalog backends return extremely broad "still image" hits for any query term,
  // which drowns movement themes (e.g. Surrealism) in irrelevant photos and slows pool growth.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'surrealism_expanded') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      // Drop sources that are high-noise for Surrealism discovery.
      if (fn.name === 'fetchYale') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBHL') return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchScienceHistory') return false;
      if (fn.name === 'fetchGallica') return false;
      // Bibliotheca Palatina Digital (Heidelberg): always 0 relevant for Surrealism.
      if (fn.name === 'fetchHeidelberg') return false;
      // Wikimedia is valuable for some themes but is extremely noisy for Surrealism keywords.
      if (fn.name === 'fetchWikimedia' || fn.name === 'fetchWikimediaCategory') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Hermeticism: "hermetic" collides with "hermetically sealed" science texts and name-collision photo archives.
  // Keep high-yield museum/manuscript sources; drop the noisiest large photo/catalog backends in ultraFocus.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'hermetic') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Andean Civilisations: library/photo backends are extremely noisy for broad terms like "andean" / "peru".
  // Prefer museum/collection sources in ultraFocus to keep the first grid tightly pre-Columbian Andean.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'andean') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchYale') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Mesoamerican Civilisations: "codex" and broad manuscript terms flood European medieval catalogs (Codex Manesse).
  // Prefer museum/collection sources in ultraFocus (mirror andean). Always apply for single-theme runs (any src=).
  if (Array.isArray(keys) && keys.length === 1 && keys[0] === 'mesoamerican') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchYale') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Chinese Sacred & Taoist: "chinese" collides with massive documentary photo/library catalogs.
  // In ultraFocus, drop the noisiest high-volume backends to keep results iconographic (temples, deities, ritual prints).
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'chinese') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchYale') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // North American Folk Magic: "folk" + place words collide badly with photo/library catalogs (quilts, barns, plantations).
  // Prefer museum/medical/manuscript sources; drop the noisiest high-volume aggregators in ultraFocus.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'north_american_folk_magic') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchWikimedia' || fn.name === 'fetchWikimediaCategory') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchYale') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Himalayan & Tibetan Buddhist: drop high-noise catalog/photo sources in ultraFocus.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'himalayan') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchWikimedia' || fn.name === 'fetchWikimediaCategory') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchYale') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Eurasian Steppe Cultures: "Attila", "Siberian", "Amazon" collide with concerts, taxonomy, Greek vases.
  // Prefer museums + aggregators; keep Wikimedia (strong Scythian/Golden Horde imagery). Drop open-photo and manuscript floods.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'eurasian_steppe') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBHL') return false;
      if (fn.name === 'fetchOpenverse') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Korean Art & Buddhism: drop herbarium/library/catalog sources in ultraFocus that collide on "korean" species/demonyms.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'korean') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchBSB') return false;
      if (fn.name === 'fetchGallica') return false;
      if (fn.name === 'fetchTePapa') return false;
      if (fn.name === 'fetchEuropeana') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchYale') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchHistorypin') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchWikimedia' || fn.name === 'fetchWikimediaCategory') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Southeast Asian Art & Iconography: broad regional terms collide heavily with library/catalog sources.
  // In ultraFocus, prefer museum/IIIF art sources; drop high-volume library/metadata backends.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length === 1 && keys[0] === 'southeast_asian') {
    sourcesToQuery = sourcesToQuery.filter(function(fn) {
      if (!fn || !fn.name) return false;
      if (fn.name === 'fetchNypl') return false;
      if (fn.name === 'fetchYale') return false;
      if (fn.name === 'fetchInternetArchive') return false;
      if (fn.name === 'fetchBodleian') return false;
      if (fn.name === 'fetchHeidelberg') return false;
      if (fn.name === 'fetchBSB') return false;
      if (fn.name === 'fetchPolona') return false;
      if (fn.name === 'fetchGallica') return false;
      if (fn.name === 'fetchFlickrCommons') return false;
      if (fn.name === 'fetchHistorypin') return false;
      return true;
    });
    if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
  }

  // Folk Magic & Shamanism: broad location words + "magic" collide heavily with library/photo sources,
  // and many museum APIs have sparse tagging. For multi-theme section runs, prioritize the archives that
  // produce relevant hits quickly (Wellcome, Europeana, Wikimedia, Met) and drop the noisiest/slowest.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length >= 3) {
    var FOLK_MAGIC_SECTION = new Set([
      'european_folk_magic',
      'north_american_folk_magic',
      'latin_american_folk_magic',
      'afro_brazilian_traditions',
      'caribbean_diaspora_spirit_traditions',
    ]);
    var allFolk = true;
    for (var fk = 0; fk < keys.length; fk++) {
      if (!FOLK_MAGIC_SECTION.has(keys[fk])) { allFolk = false; break; }
    }
    if (allFolk) {
      sourcesToQuery = sourcesToQuery.filter(function(fn) {
        if (!fn || !fn.name) return false;
        // Drop high-noise / low-yield for these themes.
        if (fn.name === 'fetchNypl') return false;
        if (fn.name === 'fetchYale') return false;
        if (fn.name === 'fetchBodleian') return false;
        if (fn.name === 'fetchHeidelberg') return false;
        if (fn.name === 'fetchInternetArchive') return false;
        if (fn.name === 'fetchFlickrCommons') return false;
        if (fn.name === 'fetchHistorypin') return false;
        if (fn.name === 'fetchScienceHistory') return false;
        if (fn.name === 'fetchBSB') return false;
        if (fn.name === 'fetchBHL') return false;
        return true;
      });
      if (!sourcesToQuery.length) sourcesToQuery = ALL_SOURCES;
    }
  }

  // Te Papa is not a general art-history backend — only wire it when a theme is explicitly tier 1/2 in
  // tepapa-theme-entry-points (Pacific or curated NZ/Pacific-adjacent). Otherwise it still consumed rotation
  // budget and confused grids (e.g. Expressionism) even when queries were empty.
  if ((!srcRaw || srcRaw === 'all') && Array.isArray(keys) && keys.length) {
    var tepapaThemeGate = require('../config/tepapa-theme-entry-points');
    if (!tepapaThemeGate.tepapaFetcherAllowedForThemeKeys(keys)) {
      sourcesToQuery = sourcesToQuery.filter(function(fn) {
        return fn && fn.name !== 'fetchTePapa';
      });
    }
  }

  var singleArchive = sourcesToQuery.length === 1;
  var primaryFetcher = singleArchive ? sourcesToQuery[0] : null;

  // Soft vs hard wall-clock: soft stops new P1 rounds early; hard is the absolute ceiling (P2/LR/fill may run between).
  var N = keys.length;
  var cfg = buildSearchConfig({
    keys: keys,
    count: count,
    sourcesToQuery: sourcesToQuery,
    srcRaw: srcRaw,
    totalArchiveCount: ALL_SOURCES.length,
    continuation: continuation,
  });
  var fewThemes = cfg.fewThemes;
  var sectionQuick = cfg.sectionQuick;
  var fewMultiWide = cfg.fewMultiWide;
  var wideMultiTightOrchestration = cfg.wideMultiTightOrchestration;
  var riskProfile = cfg.riskProfile;
  var riskPolicy = cfg.riskPolicy;
  var discoverProfile = cfg.discoverProfile;
  var phasePlan = riskPolicy;
  var veryFewThemes = cfg.veryFewThemes;
  var microFocus = cfg.microFocus;
  var ultraFocus = cfg.ultraFocus;
  var bulkRecallMode = cfg.bulkRecallMode;
  /** Multi-archive wide runs (few themes, section 9–56, or bulk): larger P1/P2/LR chunks than thin multi. */
  var multiWideChunk = !singleArchive && (bulkRecallMode || sectionQuick || fewMultiWide);
  var perTheme = cfg.perTheme;
  var perSource = cfg.perSource;
  var fetchN = cfg.fetchN;
  var bucketCapPerSource = cfg.bucketCapPerSource;
  var CONCURRENCY = cfg.CONCURRENCY;
  var P1_ROUNDS = cfg.P1_ROUNDS;
  var P1_TERMS_PER_ROUND = cfg.P1_TERMS_PER_ROUND;
  var P1_CAP = cfg.P1_CAP;
  var P1_PASS_CAP = cfg.P1_PASS_CAP;
  var fetchN_P1 = cfg.fetchN_P1;
  var WIKI_CAP = cfg.WIKI_CAP;
  var wikiCapEffective = cfg.wikiCapEffective;
  var LR_CAP = cfg.LR_CAP;
  var LR_ROUNDS = cfg.LR_ROUNDS;
  var LR_ROUNDS_USE = cfg.LR_ROUNDS_USE;
  var SRCS_PER_THEME = cfg.SRCS_PER_THEME;
  var P2_ENABLED = cfg.P2_ENABLED;
  var maxTotal = cfg.maxTotal;
  var wikiTimedQueryCap = cfg.wikiTimedQueryCap;
  var skipGlobalUrlDedup = cfg.skipGlobalUrlDedup;
  var LATTICE_WAVES = cfg.LATTICE_WAVES;

  if (bulkRecallMode && !singleArchive) {
    LATTICE_WAVES = 0;
  }
  // fewMultiWide (3–8 themes): keep Wikimedia category / slow-source walls tight. Long wikiTimedQueryCap values
  // can dominate the run (many category tasks each waiting a full wall).
  if (!singleArchive && fewMultiWide && !bulkRecallMode) {
    wikiTimedQueryCap = Math.min(wikiTimedQueryCap, 28000);
  }
  if (!singleArchive && microFocus && !bulkRecallMode) {
    // Large single-theme grids: search-config sets deep P1/LR — do not crush back to 2×3 (debug 19: fuse at 2 rows).
    if (ultraFocus && !(discoverProfile && discoverProfile.suppressIndexUltraFocusClamp)) {
      if (count < 48) {
        P1_ROUNDS = Math.min(2, P1_ROUNDS);
        P1_TERMS_PER_ROUND = Math.min(count <= 12 ? 2 : 3, P1_TERMS_PER_ROUND);
        LR_ROUNDS_USE = Math.min(count <= 12 ? 3 : 4, LR_ROUNDS_USE);
        fetchN_P1 = Math.min(fetchN_P1, 88);
        wikiTimedQueryCap = Math.min(wikiTimedQueryCap, 48000);
        P1_PASS_CAP = Math.min(P1_PASS_CAP, 6500);
        P1_CAP = Math.min(P1_CAP, 7500);
        LR_CAP = Math.min(LR_CAP, 10000);
      } else {
        P1_ROUNDS = Math.min(9, Math.max(6, P1_ROUNDS));
        P1_TERMS_PER_ROUND = Math.min(8, Math.max(6, P1_TERMS_PER_ROUND));
        LR_ROUNDS_USE = Math.min(10, Math.max(7, LR_ROUNDS_USE));
        fetchN_P1 = Math.min(120, Math.max(fetchN_P1, 96));
        wikiTimedQueryCap = Math.min(88000, Math.max(wikiTimedQueryCap, 52000));
        P1_PASS_CAP = Math.max(P1_PASS_CAP, 11000);
        P1_CAP = Math.max(P1_CAP, 12000);
        LR_CAP = Math.max(LR_CAP, 12000);
      }
    } else if (!ultraFocus) {
      // N=2 (microFocus but not ultraFocus): moderate clamp to keep wall time reasonable.
      // ultraFocus + suppressIndexUltraFocusClamp: search-config + applyDiscoverProfile own all values.
      P1_ROUNDS = Math.min(P1_ROUNDS, 6);
      P1_TERMS_PER_ROUND = Math.min(P1_TERMS_PER_ROUND, 5);
      LR_ROUNDS_USE = Math.min(LR_ROUNDS_USE, 5);
      fetchN_P1 = Math.min(fetchN_P1, 96);
      wikiTimedQueryCap = Math.min(wikiTimedQueryCap, 72000);
      P1_PASS_CAP = Math.min(P1_PASS_CAP, 14000);
      P1_CAP = Math.min(P1_CAP, 15000);
      LR_CAP = Math.min(LR_CAP, 14000);
    }
    fetchN = Math.min(fetchN, 120);
  }
  var _srcCt = sourcesToQuery.length || 1;
  var chunkSzMicroMulti = (!singleArchive && microFocus)
    ? (ultraFocus
      ? Math.min(480, Math.max(144, _srcCt * 8))
      : Math.min(48, Math.max(28, _srcCt + 6)))
    : 0;

  var wallBudget = new SearchBudget({
    singleArchive: singleArchive,
    N: N,
    count: count,
    uxWallMs: cfg.uxSearchWallMs,
    hardCeilingMs: cfg.hardCeilingMs,
    riskProfile: cfg.riskProfile,
  });
  var _searchT0 = wallBudget.t0();

  // Run-level abort: enforce UX hard end by canceling in-flight fetches and stopping new work.
  var _runAbort = new AbortController();
  var _runAbortTimer = null;
  (function armRunAbort() {
    var msLeft = wallBudget.uxHardEnd - Date.now();
    if (!(msLeft > 0)) {
      try { _runAbort.abort(); } catch (e) {}
      return;
    }
    _runAbortTimer = setTimeout(function() {
      try { _runAbort.abort(); } catch (e) {}
    }, msLeft);
  })();
  // Wire an optional external signal (e.g. from the SSE request close event) so that a client
  // disconnect or UI "Stop" click immediately aborts all in-flight API fetches.
  if (externalSignal && typeof externalSignal.addEventListener === 'function') {
    if (externalSignal.aborted) {
      try { _runAbort.abort(); } catch (e) {}
    } else {
      externalSignal.addEventListener('abort', function() {
        try { _runAbort.abort(); } catch (e) {}
      }, { once: true });
    }
  }
  setSearchAbortSignal(_runAbort.signal);

  var _softUntil = wallBudget.softUntil;
  var _hardUntil = wallBudget.hardUntil;
  function searchSoftOverBudget() {
    return wallBudget.searchSoftOverBudget();
  }
  function searchHardOverBudget() {
    return wallBudget.searchHardOverBudget();
  }
  function extendHardBudgetOnce(extraMs) {
    wallBudget.extendHardBudgetOnce(extraMs);
    _hardUntil = wallBudget.hardUntil;
  }
  function syncHardUntil() {
    _hardUntil = wallBudget.hardUntil;
  }

  var searchStats = {
    timedQueryCalls: 0,
    timedQueryNonEmpty: 0,
    timedQueryTimeouts: 0,
    timedQueryErrors: 0,
    timedQueryEmpty: 0,
  };
  /** Task-level ingest + dry-skip counters for debug export. */
  var runDiag = {
    tasksSkippedDryStreak: 0,
    apiRowsTotal: 0,
    poolAddsFromTasks: 0,
    ingestByFetcher: Object.create(null),
  };
  var phasePoolGrowth = Object.create(null);
  /** Rows actually added to buckets per fetcher (from makeTask delta). */
  var fetcherRowsAccepted = Object.create(null);
  /** True only when a fetcher actually contributed at least one row to the pool this run. */
  var fetcherContributed = Object.create(null);
  /** Last accept timestamp per fetcher (ms). */
  var fetcherLastAcceptedAt = Object.create(null);
  /** Rows accepted per theme key (from makeTask delta). */
  var themeRowsAccepted = Object.create(null);
  /** Rows accepted per (fetcher, theme) pair. */
  var fetcherThemeRowsAccepted = Object.create(null);
  /** Attempts per (fetcher, theme) pair. */
  var fetcherThemeAttempts = Object.create(null);
  /** Last accept timestamp per theme key (ms). */
  var themeLastAcceptedAt = Object.create(null);
  /** Task attempts per theme key (counts dry-skip as attempts too). */
  var themeTaskAttempts = Object.create(null);
  /** Per-fetcher timedQuery outcomes (fn.name key). */
  var fetcherQueryStats = Object.create(null);
  function bumpFetcherQueryStat(fnName, kind) {
    if (!fnName) return;
    if (!fetcherQueryStats[fnName]) {
      fetcherQueryStats[fnName] = { calls: 0, nonEmpty: 0, empty: 0, timeouts: 0, errors: 0 };
    }
    fetcherQueryStats[fnName].calls++;
    if (kind === 'nonEmpty') fetcherQueryStats[fnName].nonEmpty++;
    else if (kind === 'empty') fetcherQueryStats[fnName].empty++;
    else if (kind === 'timeout') fetcherQueryStats[fnName].timeouts++;
    else if (kind === 'error') fetcherQueryStats[fnName].errors++;
  }
  /** Circuit-breaker state: stop scheduling fetchers that repeatedly timeout/return empty. */
  var fetcherConsecutiveTimeouts = Object.create(null);
  var fetcherConsecutiveEmpty = Object.create(null);
  var fetcherCircuitTrippedAt = Object.create(null);
  function tripFetcherCircuit(fetcherName, why) {
    if (!fetcherName) return;
    if (fetcherCircuitTrippedAt[fetcherName]) return;
    fetcherCircuitTrippedAt[fetcherName] = Date.now();
    // Also cool down the backend family so sibling endpoints don't burn the same wall in this run.
    applyCooldownToBackendFamily(fetcherName, Date.now() + 10 * 60000);
    if (traceApi) {
      apiHttpTrace.push({ kind: 'circuit', fetcher: fetcherName, why: why || 'tripped', t: Date.now() });
      if (apiHttpTrace.length >= 150) apiHttpTrace.shift();
    }
  }
  function noteFetcherOutcome(fetcherName, kind) {
    if (!fetcherName) return;
    if (kind === 'nonEmpty') {
      fetcherConsecutiveTimeouts[fetcherName] = 0;
      fetcherConsecutiveEmpty[fetcherName] = 0;
      return;
    }
    if (kind === 'timeout' || kind === 'error') {
      fetcherConsecutiveTimeouts[fetcherName] = (fetcherConsecutiveTimeouts[fetcherName] || 0) + 1;
      fetcherConsecutiveEmpty[fetcherName] = 0;
    } else if (kind === 'empty') {
      fetcherConsecutiveEmpty[fetcherName] = (fetcherConsecutiveEmpty[fetcherName] || 0) + 1;
      fetcherConsecutiveTimeouts[fetcherName] = 0;
    }
    var qs = fetcherQueryStats[fetcherName] || null;
    var elapsed = Date.now() - _searchT0;
    // Trip fast in multi-archive when a fetcher is clearly dead. Keep single-archive tolerant.
    if (!singleArchive && qs && !fetcherCircuitTrippedAt[fetcherName]) {
      var timeouts = qs.timeouts || 0;
      var empties = qs.empty || 0;
      var calls = qs.calls || 0;
      // When the pool is still empty, be extremely aggressive: one slow/timeout-prone source can stall the
      // entire run before any fast producer seeds the first buckets.
      var poolIsEmpty = false;
      try { poolIsEmpty = typeof totalBuckets === 'function' ? (totalBuckets() <= 0) : false; } catch (e) {}
      if (poolIsEmpty && elapsed >= 8000) {
        if (timeouts >= 1) {
          tripFetcherCircuit(fetcherName, 'pool0_timeout');
          return;
        }
        if (empties >= 6 && (qs.nonEmpty || 0) <= 0) {
          tripFetcherCircuit(fetcherName, 'pool0_empty_streak');
          return;
        }
      }
      // Timeout-heavy: 3 consecutive timeouts early, or 5 timeouts total.
      if ((fetcherConsecutiveTimeouts[fetcherName] || 0) >= 3 && elapsed < 60000) {
        tripFetcherCircuit(fetcherName, '3_consecutive_timeouts_early');
      } else if (timeouts >= 5 && elapsed < 120000) {
        tripFetcherCircuit(fetcherName, '>=5_timeouts');
      } else if (calls >= 12 && timeouts / Math.max(1, calls) >= 0.65) {
        tripFetcherCircuit(fetcherName, 'timeout_rate_high');
      } else if (
        // Empty-only: lots of empties + no contribution: omit so it doesn't repeat across every theme.
        (fetcherConsecutiveEmpty[fetcherName] || 0) >= 8
        && elapsed >= 12000
        && (fetcherRowsAccepted[fetcherName] || 0) <= 0
        && (qs.nonEmpty || 0) <= 0
        && empties >= 10
      ) {
        tripFetcherCircuit(fetcherName, 'empty_streak_no_contribution');
      }
    }
  }
  /** One settled timedQuery per fetcher (ok, [], timeout, error) — incomplete results must not skip archives. */
  var fetcherAttempted = Object.create(null);
  /** Single-theme × all archives: consecutive tasks that added 0 pool rows — stop burning full timeouts on dead sources. */
  var fetcherConsecutiveDryAdds = Object.create(null);
  /** Multi-archive tight profiles: consecutive dry adds per (fetcher name, theme key) — IA may work for one theme and not another. */
  var fetcherThemeDryAdds = Object.create(null);
  function markFetcherAttempted(fn) {
    if (fn && fn.name) fetcherAttempted[fn.name] = true;
  }
  function allSourcesHaveHadAttempt() {
    for (var ai = 0; ai < sourcesToQuery.length; ai++) {
      var sq = sourcesToQuery[ai];
      if (!sq || !sq.name) continue;
      if (!fetcherAttempted[sq.name]) return false;
    }
    return true;
  }
  function currentAssemblyDistinctSources() {
    return distinctRecordSourcesInAssembly(assembleResults(count));
  }
  /** Single-archive and true bulk may exit as soon as the grid is satisfied. Other multi-archive runs must not
   * `return doneResult` after the first satisfied partial — that skipped most P1/P2/LR tasks and left fetchersNeverAttempted long (see diagnostics).
   * Section-quick (9–56 themes) and few-multi-wide (3–8): allow exit when the grid is already length + diversity satisfied — otherwise one fast
   * museum (e.g. AIC) monopolizes and we never try other archives. Smaller multi picks without those flags still rotate until every fetcher has been attempted.
   * Do not time-box “all fetchers attempted” for section-quick: a 40s bypass caused runs to short-circuit while the pool was still empty for many themes. */
  function multiArchiveOkToShortCircuit() {
    if (singleArchive) return true;
    if (bulkRecallMode) return true;
    if (sectionQuick && gridAssemblyFull()) {
      var minShortCircuitSources = sourcesToQuery.length >= 6 ? 4 : 2;
      if (!allSourcesHaveHadAttempt()) return false;
      if (currentAssemblyDistinctSources() < minShortCircuitSources) return false;
      var minThemedPool = sectionQuickMinThemesWithPoolRows();
      if (countThemesWithPoolRows() < minThemedPool) {
        if (Date.now() < wallBudget.uxHardEnd - 12000) return false;
      }
      return true;
    }
    if (fewMultiWide && gridAssemblyFull()) {
      if (!allSourcesHaveHadAttempt()) return false;
      return currentAssemblyDistinctSources() >= 2;
    }
    if (ultraFocus && N === 1 && keys.length === 1 && keys[0] === 'mesoamerican') {
      var elapsedMeso = Date.now() - _searchT0;
      if (elapsedMeso >= 22000) {
        try {
          var asmMeso = assembleResults(count);
          var mesoTarget = Math.min(count, Math.max(24, Math.floor(count * 0.5)));
          if (asmMeso.length >= mesoTarget) return true;
        } catch (eMesoSc) {}
      }
    }
    if (ultraFocus && N === 1) {
      var minUltraPool = Math.min(8, Math.max(4, Math.ceil(count * 0.35)));
      if (totalBuckets() < minUltraPool) return false;
      if (Date.now() < wallBudget.uxHardEnd - 15000) return false;
    }
    return allSourcesHaveHadAttempt();
  }
  /** After emitPartialIfBetter side effects: only signal “stop the search” when short-circuit is allowed. */
  function emitPartialMaybeShortcutSearch() {
    if (!emitPartialIfBetter()) return false;
    return multiArchiveOkToShortCircuit();
  }
  function timedQueryInstrumented(fn, args, capMs) {
    searchStats.timedQueryCalls++;
    var wallMs = capMs;
    var qn = fn && fn.name;
    // When a fetcher is skipped (cooldown/circuit), avoid a tight CPU spin loop by
    // adding a tiny delay before resolving.
    var SKIP_DELAY_MS = 70;
    // If a fetcher has already tripped its circuit, do not spend more wall time on it.
    // Note: there may still be in-flight calls scheduled before the trip; this prevents additional ones.
    if (qn && fetcherCircuitTrippedAt[qn]) {
      markFetcherAttempted(fn);
      bumpFetcherQueryStat(qn, 'empty');
      noteFetcherOutcome(qn, 'empty');
      searchStats.timedQueryEmpty++;
      return new Promise(function(resolve) { setTimeout(function() { resolve([]); }, SKIP_DELAY_MS); });
    }
    var cdUntil = qn ? (fetcherCooldownUntil[qn] || 0) : 0;
    if (qn && cdUntil && Date.now() < cdUntil && fetcherAttempted[qn]) {
      markFetcherAttempted(fn);
      bumpFetcherQueryStat(qn, 'empty');
      noteFetcherOutcome(qn, 'empty');
      searchStats.timedQueryEmpty++;
      return new Promise(function(resolve) { setTimeout(function() { resolve([]); }, SKIP_DELAY_MS); });
    }
    if (bulkRecallMode && !singleArchive) {
      // Queued / slow JSON sources used to get 120–150s floors → dozens of concurrent slots each burning
      // well past capMs and stretching section-wide searches to minutes. Keep a modest cushion only.
      if (qn === 'fetchWikimedia' || qn === 'fetchWikimediaCategory' || qn === 'fetchMfa' || qn === 'fetchSmithsonian') {
        wallMs = Math.min(68000, Math.max(capMs, 16000));
      } else if (
        qn === 'fetchInternetArchive'
        || qn === 'fetchEuropeana'
        || qn === 'fetchOpenverse'
        || qn === 'fetchHarvard'
        || qn === 'fetchBHL'
      ) {
        wallMs = Math.min(52000, Math.max(capMs, 18000));
      } else {
        wallMs = capMs;
      }
    } else if (!singleArchive && fn) {
      // Single-theme × all archives: honor capMs — 14–18s floors made every “empty” museum cost far more than P1_PASS_CAP.
      if (N === 1 && !bulkRecallMode) {
        wallMs = capMs;
      } else if (qn === 'fetchWikimedia' || qn === 'fetchWikimediaCategory' || qn === 'fetchMfa' || qn === 'fetchSmithsonian') {
        if (microFocus) {
          wallMs = Math.min(78000, Math.max(capMs, 18000));
        } else if (sectionQuick) {
          // Smithsonian is serial-queued + often slow; a 40s wall matched timedQueryTimeouts while HTTP never ran.
          wallMs = qn === 'fetchSmithsonian'
            ? Math.min(95000, Math.max(capMs, 50000))
            : Math.min(50000, Math.max(capMs, 12000));
        } else if (wideMultiTightOrchestration) {
          // fewMultiWide (3–8 themes) used the else branch → 150–240s floors × many empty wiki tasks → 5+ minute runs.
          if (fewMultiWide && qn === 'fetchSmithsonian') {
            wallMs = Math.min(16000, capMs);
          } else {
            wallMs = Math.min(68000, Math.max(capMs, 16000));
          }
        } else {
          wallMs = Math.min(240000, Math.max(capMs, 150000));
        }
      } else if (sectionQuick && (
        qn === 'fetchInternetArchive'
        || qn === 'fetchEuropeana'
        || qn === 'fetchOpenverse'
        || qn === 'fetchHarvard'
        || qn === 'fetchBHL'
      )) {
        wallMs = Math.min(32000, Math.max(capMs, 9500));
      } else if ((sectionQuick || fewMultiWide) && qn === 'fetchHistorypin') {
        // Often slow or unresponsive; long walls × many cells dominated section-wide timedQueryTimeouts (search-debug).
        wallMs = fewMultiWide ? Math.min(12000, Math.max(8000, Math.min(capMs, 12000))) : Math.min(14000, Math.max(capMs, 8000));
      } else if (qn === 'fetchTePapa') {
        // fetchTePapa fires queries in parallel (Promise.all); ~2×TE_PAPA_HTTP_MS worst case, not sum — keep outer wall modest.
        wallMs = Math.min(22000, Math.max(capMs, 12000));
      } else if (wideMultiTightOrchestration && (
        qn === 'fetchInternetArchive'
        || qn === 'fetchEuropeana'
        || qn === 'fetchOpenverse'
        || qn === 'fetchHarvard'
        || qn === 'fetchBHL'
      )) {
        // fewMultiWide: 16s floors × many parallel waves dominated wall time before the pool looked “multi-source”.
        var _aggFloor = fewMultiWide ? 10000 : 16000;
        wallMs = Math.min(52000, Math.max(capMs, _aggFloor));
      } else if (microFocus && (
        qn === 'fetchInternetArchive'
        || qn === 'fetchEuropeana'
        || qn === 'fetchOpenverse'
        || qn === 'fetchHarvard'
        || qn === 'fetchBHL'
      )) {
        wallMs = Math.min(62000, Math.max(capMs, 14000));
      }
    }
    return new Promise(function(resolve) {
      if (_runAbort.signal.aborted) {
        markFetcherAttempted(fn);
        bumpFetcherQueryStat(qn, 'timeout');
        noteFetcherOutcome(qn, 'timeout');
        searchStats.timedQueryTimeouts++;
        return resolve([]);
      }
      var settled = false;
      var timer = setTimeout(function() {
        if (!settled) {
          settled = true;
          markFetcherAttempted(fn);
          bumpFetcherQueryStat(qn, 'timeout');
          noteFetcherOutcome(qn, 'timeout');
          searchStats.timedQueryTimeouts++;
          resolve([]);
        }
      }, wallMs);
      fn.apply(null, args)
        .then(function(r) {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          markFetcherAttempted(fn);
          var arr = Array.isArray(r) ? r : [];
          if (arr.length) {
            bumpFetcherQueryStat(qn, 'nonEmpty');
            noteFetcherOutcome(qn, 'nonEmpty');
            searchStats.timedQueryNonEmpty++;
          } else {
            bumpFetcherQueryStat(qn, 'empty');
            noteFetcherOutcome(qn, 'empty');
            searchStats.timedQueryEmpty++;
          }
          resolve(arr);
        })
        .catch(function() {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          markFetcherAttempted(fn);
          bumpFetcherQueryStat(qn, 'error');
          noteFetcherOutcome(qn, 'error');
          searchStats.timedQueryErrors++;
          resolve([]);
        });
    });
  }

  sampler.setRuntimeFlags({
    bulkRecallMode: bulkRecallMode,
    singleArchive: singleArchive,
    microFocus: microFocus,
    fewThemesMultiSystematic: !bulkRecallMode && !singleArchive && fewThemes,
    // Treat ultraFocus (single theme × all archives) like sectionQuick for sampler cursor bias:
    // otherwise a random start can land deep in low-yield merged vocab and stall the first paint.
    // fewMultiWide (3–8 themes, e.g. whole RECURRING FORMS row): same — without this, randTerm/jitter can
    // open on niche lines → first ~10s return almost nothing while APIs are “working”.
    sectionQuickSystematic: !bulkRecallMode && !singleArchive && (sectionQuick || (ultraFocus && N === 1) || fewMultiWide),
    /** First N random/jitter term draws use anchors only (single-archive thin-start; section row: jitter hits expanded pool less). */
    anchorWarmupDraws:
      singleArchive && !bulkRecallMode ? 3
        : !singleArchive && sectionQuick && !bulkRecallMode ? 5
          : (!singleArchive && ultraFocus && N === 1 && !bulkRecallMode) ? 6
            : (!singleArchive && fewMultiWide && !bulkRecallMode) ? 4
              : 0,
  });
  sampler.setKeys(keys);
  // Every run: shuffled merged term pools + systematic cursors so all modes (single/multi archive,
  // one or many themes) get randomized order and comprehensive coverage over the session.
  sampler.initBulkSystematicTerms(keys);
  sampler.randomizeBulkCursors();

  if (N > 4 || microFocus) {
    console.log('[doSearch] '+N+' themes → singleArchive='+(singleArchive?'1':'0')+' sectionQuick='+(sectionQuick?'1':'0')+' bulkRecall='+(bulkRecallMode?'1':'0')+' concurrency='+CONCURRENCY
      +' srcsPerTheme='+SRCS_PER_THEME+' p1Rounds='+P1_ROUNDS+' p1TermsPerRound='+P1_TERMS_PER_ROUND
      +' ultra='+(ultraFocus?'1':'0')+' p2='+P2_ENABLED+' lrRounds='+LR_ROUNDS_USE+' maxTotal~'+maxTotal);
  }

  // Historical themes: reject anything dated after 1950 (when year is present in metadata).
  // Note: 'astrology' is excluded — star atlases, zodiac art, and astronomical illustration
  // are heavily represented post-1950 in museum APIs; filtering them out collapsed result counts.
  // During multi-archive fill waves: relax per-theme source caps & diversity so more unique URLs can land.
  var relaxMultiFill = false;
  // Late saturation: same relaxations as bulk/date-skips — used only when still short of `count` after normal fill.
  var desperateMode = false;
  /** Per-theme URL keys in the multi-archive pool; final assembly still dedupes globally by URL. */
  var perThemeBulkPoolDedup = !singleArchive;
  function syncBulkDesperateRelax() {
    setBulkDesperateRelax(!!bulkRecallMode && !!desperateMode);
  }

  /** Fetchers that hit dry-streak cap: omitted from theme source rings until relax / desperation / late saturation. */
  function shouldOmitFetcherFromRing(fn) {
    if (!fn || !fn.name) return false;
    if (relaxMultiFill || desperateMode || wallBudget.lateSaturationPhase) return false;
    if (fetcherCircuitTrippedAt[fn.name]) return true;
    var cd = fetcherCooldownUntil[fn.name] || 0;
    // Cooldown from 429/403: omit after this fetcher has had at least one attempt, so section-quick runs
    // do not keep scheduling Wikimedia/Chicago hundreds of times while rate-limited (search-debug).
    // Family-wide cooldown still allows a sibling fetcher's first attempt (e.g. Harvard) before that fetcher is "attempted".
    if (cd && Date.now() < cd) {
      return !!fetcherAttempted[fn.name];
    }
    // Wide multi-archive: once a source has stayed globally dry for several attempts and has never
    // produced a row in this run, stop rotating it through every theme.
    if (!singleArchive && wideMultiTightOrchestration && !sectionQuick) {
      // IMPORTANT: do not prune the source ring while only 1–2 fetchers have produced rows; that can
      // collapse the mosaic to the same two “fast responders” repeatedly even for rich themes.
      // Wait until several distinct fetchers have contributed before we start omitting dry sources.
      if (Object.keys(fetcherContributed || {}).length < 4) return false;
      var dry = fetcherConsecutiveDryAdds[fn.name] || 0;
      var accepted = fetcherRowsAccepted[fn.name] || 0;
      var qs = fetcherQueryStats[fn.name] || null;
      var elapsed = Date.now() - _searchT0;
      if (
        !sectionQuick &&
        !fewMultiWide &&
        elapsed >= 14000 &&
        accepted <= 0 &&
        dry >= 4 &&
        qs &&
        qs.nonEmpty <= 0 &&
        (qs.empty + qs.errors + qs.timeouts) >= 4
      ) {
        return true;
      }
    }
    return !!fetcherScheduleOmit[fn.name];
  }

  var HISTORICAL_THEMES = new Set([
    'alchemy','hermetic','gnostic','manuscripts','bestiaries',
    'apocalypse','engraving','emblem','botanical','zoological','anatomy','maps',
    'mythology','monsters','saints','vanitas','iconography','allegory','heraldry',
    'medieval','byzantine','jewish','kabbalah','chivalric','funerary','prehistoric'
  ]);

  var pool;
  pool = new BucketPool({
    singleArchive: singleArchive,
    primaryFetcher: primaryFetcher,
    perThemeBulkPoolDedup: perThemeBulkPoolDedup,
    skipGlobalUrlDedup: skipGlobalUrlDedup,
    count: count,
    microFocus: microFocus,
    fewThemes: fewThemes || sectionQuick,
    sectionQuick: sectionQuick,
    selectedThemeCount: keys.length,
    bucketCapPerSource: bucketCapPerSource,
    bulkRecallMode: bulkRecallMode,
    historicalThemes: HISTORICAL_THEMES,
    recentUrlKeys: recentUrlSet,
    getTotalBuckets: function() { return pool ? pool.totalBuckets() : 0; },
    getRelaxFlags: function() {
      var tb = typeof totalBuckets === 'function' ? totalBuckets() : 0;
      // Multi-archive cold start: P1 uses skipRelevance; token/glossary bridges often miss museum metadata →
      // pool 0 for 20–40s on single-theme, 2-theme, and few-multi (3–8) runs — not only section rows.
      // Accept ranked API rows once common filters passed; tb<14 keeps this a liftoff phase only.
      var liftoffTbCap = 14;
      var zeroPoolRelevanceBypass =
        !singleArchive &&
        !bulkRecallMode &&
        tb < liftoffTbCap &&
        (Date.now() - _searchT0) > 400 &&
        (sectionQuick || ultraFocus || fewMultiWide || N === 2);
      return {
        relaxMultiFill: relaxMultiFill,
        desperateMode: desperateMode,
        zeroPoolRelevanceBypass: zeroPoolRelevanceBypass,
      };
    },
  });
  var buckets = pool.buckets;
  var seen = pool.seen;
  var poolStats = pool.poolStats;
  /** Append-only accepted rows for SSE — `assembleResults` can stop growing under caps while the pool still grows. */
  var streamRowsInOrder = [];
  var lastPartialLen = 0;
  /** Rows already bundled into progress `streamPeek` (separate from partial SSE ack). */
  var lastProgressPeekIdx = 0;
  /** Rows per SSE `partial` chunk — keep moderate so each line stays parseable. */
  var STREAM_PARTIAL_BITE = 20;
  /** How many bites to push synchronously per flushStreamPartials call (avoid 100+ setImmediate rounds for deep pools). */
  var STREAM_PARTIAL_SYNC_ROUNDS = 32;
  /** Debounce SSE partial flushes so concurrent bucketAdds can batch into larger chunks. */
  var PARTIAL_FLUSH_DEBOUNCE_MS = 16;
  var partialFlushTimer = null;
  function flushPartialStreamNow() {
    if (partialFlushTimer != null) {
      try {
        clearTimeout(partialFlushTimer);
      } catch (e) {}
      partialFlushTimer = null;
    }
    flushStreamPartials();
  }
  function schedulePartialFlush() {
    if (partialFlushTimer != null) return;
    partialFlushTimer = setTimeout(function() {
      partialFlushTimer = null;
      flushStreamPartials();
    }, PARTIAL_FLUSH_DEBOUNCE_MS);
  }
  function streamRowStableKey(w) {
    if (!w || typeof w !== 'object') return '';
    var u = (w.downloadUrl || w.thumbnailUrl) ? String(w.downloadUrl || w.thumbnailUrl) : '';
    var fp = u ? imageUrlFingerprint(u) : '';
    if (fp) return fp;
    return cleanUrl(u).toLowerCase().split('?')[0];
  }
  /**
   * Keep `streamRowsInOrder` aligned with the live pool — if this list falls behind `totalBuckets`,
   * SSE `partial` sends nothing while the UI still shows a growing pool (unacceptable).
   */
  function backfillStreamRowsForPartialIfNeeded() {
    var tb = totalBuckets();
    if (tb <= 0 || streamRowsInOrder.length >= tb) return;
    var seen = Object.create(null);
    var si;
    var fk;
    for (si = 0; si < streamRowsInOrder.length; si++) {
      fk = streamRowStableKey(streamRowsInOrder[si]);
      if (fk) seen[fk] = true;
    }
    var flat;
    try {
      flat = assembler.flatPreviewRows(tb);
    } catch (e) {
      flat = null;
    }
    if (flat && flat.length) {
      var fj;
      var wj;
      var kj;
      var nop = 0;
      for (fj = 0; fj < flat.length && streamRowsInOrder.length < tb; fj++) {
        wj = flat[fj];
        kj = streamRowStableKey(wj);
        if (!kj) kj = 'nop::' + String(nop++) + '::' + String(wj && wj.source);
        if (seen[kj]) continue;
        seen[kj] = true;
        streamRowsInOrder.push(wj);
      }
    }
    /** If preview failed but buckets have rows, walk buckets so streaming never stays empty. */
    if (streamRowsInOrder.length < tb) {
      var b = buckets;
      var srcKeys = Object.keys(b).filter(function(s) {
        return b[s] && b[s].length;
      });
      srcKeys.sort();
      var ski;
      var bi;
      var w;
      var k2;
      var n2 = 0;
      for (ski = 0; ski < srcKeys.length && streamRowsInOrder.length < tb; ski++) {
        var arr = b[srcKeys[ski]];
        for (bi = 0; bi < arr.length && streamRowsInOrder.length < tb; bi++) {
          w = arr[bi];
          if (!w) continue;
          k2 = streamRowStableKey(w);
          if (!k2) k2 = 'walk::' + srcKeys[ski] + '::' + String(n2++);
          if (seen[k2]) continue;
          seen[k2] = true;
          streamRowsInOrder.push(w);
        }
      }
    }
  }
  function bucketAdd(w, themeKey, term, skipRelevance, fetcherFn) {
    var before = pool.totalBuckets();
    if (fetcherFn && fetcherFn.name) w._fetcherName = fetcherFn.name;
    pool.add(w, themeKey, term, skipRelevance);
    if (pool.totalBuckets() > before) {
      streamRowsInOrder.push(w);
      // SSE only — debounced bites so concurrent adds batch before onPartial.
      if (pool.totalBuckets() <= 3) {
        flushPartialStreamNow();
      } else {
        schedulePartialFlush();
      }
      if (fetcherFn && fetcherFn.name) {
        fetcherContributed[fetcherFn.name] = true;
      }
    }
  }
  function totalBuckets() {
    return pool.totalBuckets();
  }
  function themeCount(k) {
    return pool.themeCount(k);
  }
  function countThemesWithPoolRows() {
    var n = 0;
    for (var wi = 0; wi < keys.length; wi++) {
      if (themeCount(keys[wi]) > 0) n++;
    }
    return n;
  }
  function sectionQuickMinThemesWithPoolRows() {
    return Math.max(2, Math.min(keys.length, Math.ceil(keys.length * 0.34)));
  }

  // ── Wikimedia category fetches — started in background ──────────────────
  // When the user picks a single non-Wikimedia archive, skip category merges so we
  // do not mark the run "satisfied" from Commons and skip Met/LR passes.
  var catFetches = [];
  var allowWikiCats = srcRaw === 'all' || srcRaw.split(',').map(function(s) { return s.trim(); }).indexOf('wikimedia') !== -1;
  /** Section-wide (9+ themes): 5 categories × many esoteric themes = tens of Commons-only merges; scale down + hard cap. */
  var maxCategoryTasks = sectionQuick && N >= 9 ? Math.min(32, 10 + N) : 9999;
  var catTake;
  if (N > 8 && !sectionQuick) {
    catTake = 1;
  } else if (sectionQuick && N >= 9) {
    catTake = N >= 28 ? 1 : (N >= 16 ? 2 : 3);
  } else if (veryFewThemes) {
    catTake = 5;
  } else if (fewThemes) {
    catTake = 5;
  } else if (sectionQuick) {
    catTake = 5;
  } else {
    catTake = 3;
  }
  for (var catTheme in WIKIMEDIA_CATEGORIES) {
    if (!allowWikiCats) break;
    if (catFetches.length >= maxCategoryTasks) break;
    if (keys.indexOf(catTheme) !== -1) {
      (function(ct) {
        var catPool = WIKIMEDIA_CATEGORIES[ct].slice();
        shuffle(catPool);
        var cats = catPool.slice(0, Math.min(catTake, catPool.length));
        cats.forEach(function(cat) {
          if (catFetches.length >= maxCategoryTasks) return;
          catFetches.push((function(c_, ct_) {
            return function() {
              return timedQueryInstrumented(fetchWikimediaCategory, [c_, fetchN], wikiTimedQueryCap)
                .then(function(rs){ return { ct: ct_, set: rs }; });
            };
          })(cat, ct));
        });
      })(catTheme);
    }
  }

  function pickRowStreamLite(w) {
    if (!w || typeof w !== 'object') return null;
    var dl = w.downloadUrl || w.imageUrl || w.thumbnailUrl || w.imgUrl || w.url || w.previewUrl || '';
    var th = w.thumbnailUrl || w.thumbnail || w.thumbUrl || w.smallUrl || dl || '';
    return {
      downloadUrl: dl,
      thumbnailUrl: th,
      sourceUrl: w.sourceUrl || w.objectUrl || w.link || '',
      source: w.source,
      title: String(w.title != null ? w.title : '').slice(0, 800),
      artist: String(w.artist != null ? w.artist : '').slice(0, 400),
      date: w.date == null ? '' : String(w.date),
      description: String(w.description != null ? w.description : '').slice(0, 1200),
      _themeLabel: w._themeLabel,
      _theme: w._theme,
      _searchTerm: w._searchTerm,
    };
  }
  /** Progress `streamPeek` only — no description (huge JSON was stalling/breaking SSE before thumbnails). */
  function pickRowStreamPeek(w) {
    if (!w || typeof w !== 'object') return null;
    var dl = w.downloadUrl || w.imageUrl || w.thumbnailUrl || w.imgUrl || w.url || w.previewUrl || '';
    var th = w.thumbnailUrl || w.thumbnail || w.thumbUrl || w.smallUrl || dl || '';
    return {
      downloadUrl: dl,
      thumbnailUrl: th,
      sourceUrl: w.sourceUrl || w.objectUrl || w.link || '',
      source: w.source,
      title: String(w.title != null ? w.title : '').slice(0, 400),
      artist: String(w.artist != null ? w.artist : '').slice(0, 200),
      date: w.date == null ? '' : String(w.date),
      description: '',
      _themeLabel: w._themeLabel,
      _theme: w._theme,
      _searchTerm: w._searchTerm,
    };
  }
  /** Bundle thumbnails into progress events so the Discover UI paints even if standalone `partial` SSE is delayed or buffered. */
  function attachStreamPeek() {
    backfillStreamRowsForPartialIfNeeded();
    var n = streamRowsInOrder.length;
    if (lastProgressPeekIdx >= n) return null;
    var take = Math.min(32, n - lastProgressPeekIdx);
    var slice = streamRowsInOrder.slice(lastProgressPeekIdx, lastProgressPeekIdx + take);
    lastProgressPeekIdx += take;
    var out = [];
    for (var pi = 0; pi < slice.length; pi++) {
      var pr = pickRowStreamPeek(slice[pi]);
      if (pr) out.push(pr);
    }
    return out.length ? out : null;
  }
  var progress = createSearchProgress({
    onProgress: onProgress,
    searchT0: _searchT0,
    getBuckets: function() { return buckets; },
    sourcesToQuery: sourcesToQuery,
    allowWikiCats: allowWikiCats,
    totalBuckets: totalBuckets,
    THEMES: THEMES,
    queryTermAuditMax: 260,
    attachStreamPeek: attachStreamPeek,
  });
  var queryTermAudit = progress.queryTermAudit;
  var nextQuerySeq = progress.nextQuerySeq;
  var emitQueryStart = progress.emitQueryStart;
  var emitProgressBase = progress.emitProgress;
  var emitProgress = function(fn_, themeKey, termStr, added, querySeq, ingestMeta) {
    recordTermQueryOutcome(themeKey, termStr, fn_ && fn_.name ? fn_.name : '', added, ingestMeta);
    var tb = totalBuckets();
    // Partial SSE first (small bites) so the grid paints before the progress line + streamPeek JSON.
    if (tb > 0) {
      schedulePartialFlush();
    }
    return emitProgressBase.call(progress, fn_, themeKey, termStr, added, querySeq, ingestMeta);
  };

  var sourceRing = createThemeSourceRing({
    shuffle: shuffle,
    keys: keys,
    sourcesToQuery: sourcesToQuery,
    singleArchive: singleArchive,
    bulkRecallMode: bulkRecallMode,
    sectionQuick: sectionQuick,
    microFocus: microFocus,
    srcsPerTheme: SRCS_PER_THEME,
    getBuckets: function() { return buckets; },
    hasFetcherContribution: function(fn) {
      return !!(fn && fn.name && fetcherContributed[fn.name]);
    },
    shouldOmitFetcher: shouldOmitFetcherFromRing,
    pinTePapaFirst: false,
  });
  function reshuffleRotSources() {
    sourceRing.reshuffleRotSources();
  }
  function pinInternetArchiveLastOn(arr) {
    sourceRing.pinInternetArchiveLastOn(arr);
  }
  function pinInternetArchiveLast() {
    sourceRing.pinInternetArchiveLast();
  }
  function gridStillShortApprox() {
    try {
      if (assembler && typeof assembler.assembleResults === 'function') {
        return assembler.assembleResults(count).length < count;
      }
    } catch (e) {}
    return totalBuckets() < count;
  }
  function sourcesForTheme(k) {
    var base = sourceRing.sourcesForTheme(k);
    var elapsed = Date.now() - _searchT0;
    // Diversity-first: when we still don't have enough distinct record-source buckets for the grid,
    // prioritize sources that have not yet produced any bucket for this theme.
    // This prevents early wall-clock from being monopolized by 1–2 fast producers (common in ultraFocus).
    if (
      !singleArchive &&
      !relaxMultiFill &&
      !desperateMode &&
      !wallBudget.lateSaturationPhase &&
      elapsed >= 2500 &&
      elapsed < 90000
    ) {
      try {
        // Single-theme ultra (N=1 ⇒ microFocus): zero-bucket-first spreads every wave across slow archives before
        // Met/Wikimedia return rows — pool stays ~single digits for a minute. Defer diversity ordering until the
        // pool is deep enough that fast producers have had room to run.
        // Old window (60s / 96 rows) kept zero-bucket-first off — one or two fast museums owned the first minute.
        var ultraDeferDiversity =
          ultraFocus &&
          N === 1 &&
          elapsed < 9000 &&
          totalBuckets() < Math.max(28, Math.ceil(count * 0.38));
        var ultraDiversityFloor = Math.min(8, Math.max(4, Math.ceil(count * 0.35)));
        if (ultraFocus && N === 1 && elapsed > 12000 && totalBuckets() < ultraDiversityFloor) {
          ultraDeferDiversity = false;
        }
        // Section runs (e.g. 16–28 themes): diversity-first can starve the pool early by fanning out to
        // slow/empty archives — but a 42s / 64-row defer let Met+one aggregator own the first ~30s of every run.
        // Shorter defer + lower bucket floor so we rotate in a 4th+ collection before ~30s when the grid is wide.
        var sectionDeferDiversity =
          sectionQuick &&
          N >= 12 &&
          elapsed < (N <= 16 ? 9000 : 8000) &&
          totalBuckets() < Math.max(28, Math.ceil(count * 0.5));
        if (elapsed >= 6500 && distinctSourcesInBuckets() < 4) {
          sectionDeferDiversity = false;
        }
        if (!ultraDeferDiversity && !sectionDeferDiversity && distinctSourcesInBuckets() < minDistinctSourcesForGrid()) {
          base = sourceRing.sourcesForThemeZeroBucketFirst(k);
        }
      } catch (e) {}
    }
    // Ultra single-theme: same as below but microFocus used to skip this block — every wave fanned out to ~28 APIs.
    if (!singleArchive && ultraFocus && N === 1 && !relaxMultiFill && !desperateMode && !wallBudget.lateSaturationPhase) {
      var poolU = totalBuckets();
      var ultraStageMinPool = Math.min(8, Math.max(4, Math.ceil(count * 0.35)));
      if (elapsed < 55000 && poolU < Math.max(120, Math.ceil(count * 1.35)) && (poolU >= ultraStageMinPool || elapsed >= 12000)) {
        var limitU = 20;
        var keepU = Object.create(null);
        for (var ui = 0; ui < FAST_SOURCE_ORDER.length && Object.keys(keepU).length < limitU; ui++) {
          if (FAST_SOURCE_ORDER[ui] && FAST_SOURCE_ORDER[ui].name) keepU[FAST_SOURCE_ORDER[ui].name] = true;
        }
        var stagedU = base.filter(function(fn) { return fn && fn.name && keepU[fn.name]; });
        if (stagedU.length >= Math.min(8, base.length)) base = stagedU;
      }
    }
    // Fast-first staging: few-multi + bulk used to hit responsive JSON APIs first. Section-wide (9–56) did not —
    // 24 shuffled sources × many themes meant the first ~30s often fanned out to slow/empty museums (pool≈0).
    if (!singleArchive && !microFocus && !relaxMultiFill && !desperateMode && !wallBudget.lateSaturationPhase) {
      var wideMulti = bulkRecallMode || (N >= 3 && N <= 8);
      var sectionBootstrap = sectionQuick && N >= 9 && N <= 56;
      var poolStillCriticallyLow = totalBuckets() < Math.max(10, Math.ceil(count * 0.22));
      var manyThemesStillBare = sectionBootstrap
        && (keys.length - countThemesWithPoolRows()) >= Math.max(4, Math.ceil(N * 0.3));
      // If we require !manyThemesStillBare here, section-wide runs hit the opposite case first:
      // almost every theme is bare → diversity guard blocks fast-first → rotSources fans out to
      // Tate/Europeana/shuffled museums → pool stays tiny for 20–40s. Allow fast-first until the
      // pool has a minimal liftoff (same scale as "critically low").
      var sectionLiftoffMin = Math.max(12, Math.ceil(count * 0.18));
      var fastFirstOkInSection =
        !manyThemesStillBare || totalBuckets() < sectionLiftoffMin;
      if ((wideMulti && elapsed < 6500 && totalBuckets() < Math.max(count * 1.1, count + 12))
        || (sectionBootstrap && elapsed < 52000 && poolStillCriticallyLow && fastFirstOkInSection)) {
        var limit = (N >= 96) ? 10 : (N >= 40) ? 12 : (N >= 16) ? 14 : 16;
        var keepByName = Object.create(null);
        for (var fi = 0; fi < FAST_SOURCE_ORDER.length && Object.keys(keepByName).length < limit; fi++) {
          if (FAST_SOURCE_ORDER[fi] && FAST_SOURCE_ORDER[fi].name) keepByName[FAST_SOURCE_ORDER[fi].name] = true;
        }
        var staged = base.filter(function(fn) { return fn && fn.name && keepByName[fn.name]; });
        if (staged.length >= Math.min(6, base.length)) base = staged;
      }
    }
    // Once the run has some evidence, prefer sources that are producing — but while the pool still has
    // very few record sources, strict score-sort + "producers only" collapse makes every theme schedule
    // the same 1–2 fast APIs (mosaic never diversifies). Shuffle until diversity exists, then score.
    if (!singleArchive && wideMultiTightOrchestration && elapsed >= 8000 && base.length > 1) {
      var _distB = distinctSourcesInBuckets();
      if (_distB < 6) {
        shuffle(base);
      } else {
        var scored = base.slice().sort(function(a, b) {
          function score(fn) {
            if (!fn || !fn.name) return -9999;
            var name = fn.name;
            var key = name + '::' + k;
            var themeAccepted = fetcherThemeRowsAccepted[key] || 0;
            var themeAttempts = fetcherThemeAttempts[key] || 0;
            var globalAccepted = fetcherRowsAccepted[name] || 0;
            var dry = fetcherConsecutiveDryAdds[name] || 0;
            var themeDry = fetcherThemeDryAdds[key] || 0;
            var bucketBonus = fetcherHasAnyBucket(fn) ? 25 : 0;
            var wikiBonus = (name === 'fetchWikimedia' || name === 'fetchWikimediaCategory' || name === 'fetchMfa') ? 8 : 0;
            return (
              themeAccepted * 1000 +
              globalAccepted * 40 +
              bucketBonus +
              wikiBonus -
              (themeAttempts * 3) -
              (themeDry * 60) -
              (dry * 25)
            );
          }
          return score(b) - score(a);
        });
        base = scored;
      }
      // If this theme is still empty after several attempts, narrow to proven producers — but not while
      // the overall pool is still source-starved, or we lock onto the same two globals forever.
      var themeAcc = themeRowsAccepted[k] || 0;
      var themeAtt = themeTaskAttempts[k] || 0;
      if (
        distinctSourcesInBuckets() >= 6 &&
        themeAcc <= 0 &&
        themeAtt >= Math.max(14, Math.min(22, sourcesToQuery.length * 2)) &&
        elapsed >= 42000 &&
        !sectionQuick
      ) {
        var focused = base.filter(function(fn) {
          if (!fn || !fn.name) return false;
          var name = fn.name;
          var key = name + '::' + k;
          if (name === 'fetchWikimedia' || name === 'fetchWikimediaCategory' || name === 'fetchMfa') return true;
          if ((fetcherThemeRowsAccepted[key] || 0) > 0) return true;
          if ((fetcherRowsAccepted[name] || 0) > 0) return true;
          return false;
        });
        if (focused.length >= Math.min(6, base.length)) base = focused;
      }
    }
    // Single-theme × all archives: once the pool is deep enough and diversity is basically satisfied,
    // stop fanning every wave across the full archive list — hammer only producers + Commons/MFA.
    if (
      !singleArchive &&
      ultraFocus &&
      N === 1 &&
      !relaxMultiFill &&
      !desperateMode &&
      !wallBudget.lateSaturationPhase &&
      base.length > 6 &&
      elapsed >= 12000
    ) {
      try {
        var _tbFocus = totalBuckets();
        var _distFocus = distinctSourcesInBuckets();
        var _minDFocus = minDistinctSourcesForGrid();
        if (
          _tbFocus >= Math.min(count, Math.max(12, Math.ceil(count * 0.35))) &&
          _distFocus >= Math.min(_minDFocus, Math.max(3, _minDFocus - 1))
        ) {
          var _prod = base.filter(function(fn) {
            if (!fn || !fn.name) return false;
            var nm = fn.name;
            if (nm === 'fetchWikimedia' || nm === 'fetchWikimediaCategory' || nm === 'fetchMfa') return true;
            var ku = nm + '::' + k;
            return (fetcherThemeRowsAccepted[ku] || 0) > 0 || (fetcherRowsAccepted[nm] || 0) > 0;
          });
          if (_prod.length >= 4) base = _prod;
        }
      } catch (e) {}
    }
    // Endgame: prioritize proven producers — but not while the pool still has fewer than 6 record sources,
    // or we never give slower archives a fair slice of the remaining wall.
    if (
      !singleArchive &&
      wideMultiTightOrchestration &&
      base.length > 1 &&
      gridStillShortApprox() &&
      (desperateMode || wallBudget.lateSaturationPhase || Date.now() + 14000 >= wallBudget.uxHardEnd) &&
      distinctSourcesInBuckets() >= 6
    ) {
      var producers = base.filter(function(fn) {
        if (!fn || !fn.name) return false;
        var name = fn.name;
        if (name === 'fetchWikimedia' || name === 'fetchWikimediaCategory' || name === 'fetchMfa') return true;
        var key = name + '::' + k;
        if ((fetcherThemeRowsAccepted[key] || 0) > 0) return true;
        if ((fetcherRowsAccepted[name] || 0) > 0) return true;
        var qs = fetcherQueryStats[name];
        if (qs && (qs.nonEmpty || 0) > 0) return true;
        return false;
      });
      if (producers.length >= Math.min(6, base.length)) base = producers;
    }
    return base;
  }
  function sourcesForThemeZeroBucketFirst(k) {
    return sourceRing.sourcesForThemeZeroBucketFirst(k);
  }
  function fetcherHasAnyBucket(fn) {
    return sourceRing.fetcherHasAnyBucket(fn);
  }

  var makeTask = createMakeTask({
    fetchN: fetchN,
    wikiTimedQueryCap: wikiTimedQueryCap,
    singleArchive: singleArchive,
    N: N,
    bulkRecallMode: bulkRecallMode,
    sectionQuick: sectionQuick,
    ultraFocus: ultraFocus,
    riskPolicy: riskPolicy,
    getDesperateMode: function() { return desperateMode; },
    getRelaxMultiFill: function() { return relaxMultiFill; },
    wallBudget: wallBudget,
    runSalt: runSalt,
    fetcherConsecutiveDryAdds: fetcherConsecutiveDryAdds,
    fetcherThemeDryAdds: fetcherThemeDryAdds,
    fetcherScheduleOmit: fetcherScheduleOmit,
    markFetcherAttempted: markFetcherAttempted,
    timedQueryInstrumented: timedQueryInstrumented,
    bucketAdd: bucketAdd,
    totalBuckets: totalBuckets,
    afterTask: function(ev) {
      if (!ev) return;
      var tk = ev.themeKey;
      if (tk) {
        themeTaskAttempts[tk] = (themeTaskAttempts[tk] || 0) + 1;
        if (ev.fnName) {
          var ftKey = ev.fnName + '::' + tk;
          fetcherThemeAttempts[ftKey] = (fetcherThemeAttempts[ftKey] || 0) + 1;
        }
        if (ev.added > 0) {
          themeRowsAccepted[tk] = (themeRowsAccepted[tk] || 0) + ev.added;
          themeLastAcceptedAt[tk] = Date.now();
          if (ev.fnName) fetcherContributed[ev.fnName] = true;
          if (ev.fnName) {
            var ftAccKey = ev.fnName + '::' + tk;
            fetcherThemeRowsAccepted[ftAccKey] = (fetcherThemeRowsAccepted[ftAccKey] || 0) + ev.added;
          }
        }
      }
      if (ev.fnName && ev.added > 0) {
        fetcherLastAcceptedAt[ev.fnName] = Date.now();
      }
      // Throttle Europeana/Openverse under heavy title-dedup rejection while the grid is still short.
      // (Prefer throttling over loosening dedup rules.)
      if (!relaxMultiFill && !desperateMode && !wallBudget.lateSaturationPhase && totalBuckets() < count) {
        var euroDup = poolStats.duplicateRejectEuroTitle || 0;
        if (euroDup >= 160) {
          omitBackendFamily('fetchEuropeana');
        }
      }
    },
    emitQueryStart: emitQueryStart,
    emitProgress: emitProgress,
    nextQuerySeq: nextQuerySeq,
    fetcherRowsAccepted: fetcherRowsAccepted,
    onTaskSkippedDryStreak: function() {
      runDiag.tasksSkippedDryStreak++;
    },
    onTaskIngest: function(ev) {
      if (!ev) return;
      var rr = ev.rawRows || 0;
      var pa = ev.poolAdds || 0;
      runDiag.apiRowsTotal += rr;
      runDiag.poolAddsFromTasks += pa;
      var fnm = ev.fnName;
      if (!fnm) return;
      if (!runDiag.ingestByFetcher[fnm]) {
        runDiag.ingestByFetcher[fnm] = { apiRows: 0, poolAdds: 0 };
      }
      runDiag.ingestByFetcher[fnm].apiRows += rr;
      runDiag.ingestByFetcher[fnm].poolAdds += pa;
    },
  });

  var assembler = new PoolAssembler(pool, {
    keys: keys,
    count: count,
    N: N,
    singleArchive: singleArchive,
    bulkRecallMode: bulkRecallMode,
    microFocus: microFocus,
    ultraFocus: ultraFocus,
    fewThemes: fewThemes,
    sectionQuick: sectionQuick,
    fewMultiWide: fewMultiWide,
    sourcesToQuery: sourcesToQuery,
    searchT0: _searchT0,
    allowWorkAbsoluteEnd: wallBudget.allowWorkAbsoluteEnd,
    shuffle: shuffle,
    cleanUrl: cleanUrl,
  });
  function assembleResults(n) { return assembler.assembleResults(n); }
  function resultsSatisfied(out) { return assembler.resultsSatisfied(out); }
  function distinctRecordSourcesInAssembly(out) { return assembler.distinctRecordSourcesInAssembly(out); }
  function minDistinctSourcesForGrid() { return assembler.minDistinctSourcesForGrid(); }
  function distinctSourcesInBuckets() { return assembler.distinctSourcesInBuckets(); }
  function peekAssemblyState() { return assembler.peekAssemblyState(); }
  function gridAssemblyFull() { return assembler.gridAssemblyFull(); }
  function assembledShortOfCount() { return assembler.assembledShortOfCount(); }
  function shouldSkipP2LrBecauseGridDone() { return assembler.shouldSkipP2LrBecauseGridDone(); }

  /** Snapshot of tuning knobs — surfaced in diagnostics (same intent as startup console.log). */
  var searchProfile = {
    buildId: SEARCH_BUILD_ID,
    themeCount: N,
    singleArchive: !!singleArchive,
    bulkRecallMode: !!bulkRecallMode,
    sectionQuick: !!sectionQuick,
    fewMultiWide: !!fewMultiWide,
    wideMultiTightOrchestration: !!wideMultiTightOrchestration,
    microFocus: !!microFocus,
    ultraFocus: !!ultraFocus,
    riskProfile: riskProfile,
    concurrency: CONCURRENCY,
    srcsPerTheme: SRCS_PER_THEME,
    p1Rounds: P1_ROUNDS,
    p1TermsPerRound: P1_TERMS_PER_ROUND,
    p2Enabled: !!P2_ENABLED,
    uxSearchWallMs: cfg.uxSearchWallMs,
    hardCeilingMs: cfg.hardCeilingMs,
    phasePlan: {
      discoverFastWaveEnabled: !!phasePlan.discoverFastWaveEnabled,
      bootstrapEnabled: !!phasePlan.bootstrapEnabled,
      latticeEnabled: !!phasePlan.latticeEnabled,
      preP1VocabEnabled: !!phasePlan.preP1VocabEnabled,
      labelSweepEnabled: !!phasePlan.labelSweepEnabled,
      postP2BulkEnabled: !!phasePlan.postP2BulkEnabled,
      postLRDeepEnabled: !!phasePlan.postLRDeepEnabled,
    },
    lrRoundsUse: LR_ROUNDS_USE,
    latticeWaves: LATTICE_WAVES,
    maxTotal: maxTotal,
    fetchN: fetchN,
    fetchN_P1: fetchN_P1,
    p1CapMs: P1_CAP,
    p1PassCapMs: P1_PASS_CAP,
    lrCapMs: LR_CAP,
    bucketCapPerSource: bucketCapPerSource,
    /** P1 hard segment at profile snapshot (ms); `wallBudget.hardUntil` can extend later. */
    hardBudgetMs: wallBudget.hardUntil - _searchT0,
    earlyFuseMs: wallBudget.earlyFuseMs,
    lateFuseTailMs: wallBudget.lateCompletionFuseMs,
    allowWorkAbsoluteEndMs: wallBudget.allowWorkAbsoluteEnd - _searchT0,
    wikiTimedQueryCapMs: wikiTimedQueryCap,
    bulkSaturationSoftMs: bulkRecallMode && !singleArchive ? SearchBudget.BULK_SATURATION_SOFT_MS : null,
    bulkSaturationAbsoluteMs: bulkRecallMode && !singleArchive ? SearchBudget.BULK_SATURATION_ABSOLUTE_MS : null,
    diversityChaseMaxMs: !singleArchive && sourcesToQuery.length > 1 ? SearchBudget.DIVERSITY_CHASE_MAX_MS : null,
    stagnationNoGrowthMs: !singleArchive && sourcesToQuery.length > 1 ? SearchBudget.STAGNATION_NO_GROWTH_MS : null,
  };

  function ensureBulkSaturationClock() {
    wallBudget.ensureBulkSaturationClock(bulkRecallMode, singleArchive);
  }

  function bulkPastSaturationWall() {
    return wallBudget.bulkPastSaturationWall({
      bulkRecallMode: bulkRecallMode,
      singleArchive: singleArchive,
      peekAssemblyState: peekAssemblyState,
    });
  }

  function allowMoreApiWork() {
    if (_runAbort.signal.aborted) return false;
    return wallBudget.allowMoreApiWork({
      relaxMultiFill: relaxMultiFill,
      desperateMode: desperateMode,
      singleArchive: singleArchive,
      bulkRecallMode: bulkRecallMode,
      fewMultiWide: !!fewMultiWide,
      count: count,
      peekAssemblyState: peekAssemblyState,
      assembleResults: assembleResults,
      resultsSatisfied: resultsSatisfied,
      allSourcesHaveHadAttempt: allSourcesHaveHadAttempt,
      hasPotentialNewSource: function() {
        // A "potential new source" means some selected fetcher has not yet created a record-source bucket.
        // If none remain, diversity satisfaction cannot improve via more API calls.
        for (var i = 0; i < sourcesToQuery.length; i++) {
          var fn = sourcesToQuery[i];
          if (!fn || !fn.name) continue;
          if (!fetcherAttempted[fn.name]) return true;
          if (!fetcherHasAnyBucket(fn)) return true;
        }
        return false;
      },
      markAssemblyCacheDirty: function() { pool.markAssemblyCacheDirty(); },
      wideMultiTightOrchestration: wideMultiTightOrchestration,
      sectionQuick: !!sectionQuick,
      riskPolicy: riskPolicy,
      mesoamericanUltraFocus: !!(ultraFocus && N === 1 && keys.length === 1 && keys[0] === 'mesoamerican'),
    });
  }

  function shouldAbortTasks() {
    if (_runAbort.signal.aborted) return true;
    return wallBudget.shouldAbortTasks({
      singleArchive: singleArchive,
      bulkRecallMode: bulkRecallMode,
      relaxMultiFill: relaxMultiFill,
      desperateMode: desperateMode,
      peekAssemblyState: peekAssemblyState,
      totalBuckets: totalBuckets,
      count: count,
      allSourcesHaveHadAttempt: allSourcesHaveHadAttempt,
      hasPotentialNewSource: function() {
        for (var i = 0; i < sourcesToQuery.length; i++) {
          var fn = sourcesToQuery[i];
          if (!fn || !fn.name) continue;
          if (!fetcherAttempted[fn.name]) return true;
          if (!fetcherHasAnyBucket(fn)) return true;
        }
        return false;
      },
      wideMultiTightOrchestration: wideMultiTightOrchestration,
      sectionQuick: !!sectionQuick,
      riskPolicy: riskPolicy,
    });
  }

  var needPerTheme = Math.ceil(count / Math.max(keys.length, 1));
  // LR rounds 0–1 skip themes that already have "enough" hits; with many themes + one archive,
  // needPerTheme=1 was far too aggressive (blocked refilling thin themes that already had one hit).
  // Multi-archive: needPerTheme=2 made LR skip any theme with 2+ bucket rows — most of the grid.
  var lrThemeSkipAt = (singleArchive && N > 24)
    ? Math.min(12, Math.max(needPerTheme, Math.ceil(count / 6)))
    : (!singleArchive && N > 12
        ? Math.min(14, Math.max(needPerTheme * 3, Math.ceil(count / 4)))
        : needPerTheme);
  // Bulk multi-archive: old threshold (~12) skipped LR for themes that had “enough” rows in one API but were
  // still far from `count` globally — those themes never got more cross-source queries.
  if (!singleArchive && (bulkRecallMode || sectionQuick) && N > 8) {
    lrThemeSkipAt = Math.max(lrThemeSkipAt, Math.min(40, needPerTheme * 6 + Math.ceil(count / 3)));
  }

  /** When streaming (onPartial set), periodic pump so thumbnails flush even if add/emit paths miss a beat. */
  var _partialStreamPumpIv = null;
  var _gridReadyEmitted = false;
  // First satisfied multi-archive slice (optional). Single-archive / bulk still freeze for stable UI; otherwise
  // `buildSearchResult` prefers a final `assembleResults` from the full pool so late sources improve diversity.
  var frozenGrid = null;
  var mandatoryStragglerWavesRun = 0;
  var mandatoryStragglerWavesCap = 0;
  var mandatoryStragglerRan = false;
  var endgameExitReason = null;

  function poolImageDedupeKey(w) {
    return cleanUrl((w && (w.downloadUrl || w.thumbnailUrl)) || '').toLowerCase().split('?')[0].slice(0, 100);
  }

  /** Unique image URLs in pool vs raw row count; per-source bucket sizes; per-theme rows; thin themes. */
  function computePoolRoiMetrics() {
    var uniq = Object.create(null);
    var tb = 0;
    var bucketSizesBySource = {};
    var themeCounts = Object.create(null);
    keys.forEach(function(k) { themeCounts[k] = 0; });
    Object.keys(buckets).forEach(function(src) {
      var arr = buckets[src] || [];
      bucketSizesBySource[src] = arr.length;
      tb += arr.length;
      for (var i = 0; i < arr.length; i++) {
        var w = arr[i];
        if (!w) continue;
        uniq[poolImageDedupeKey(w)] = true;
        var tk = w._theme;
        if (tk && themeCounts[tk] !== undefined) themeCounts[tk]++;
      }
    });
    var themesWithZeroHits = keys.filter(function(k) { return (themeCounts[k] || 0) === 0; });
    return {
      uniqueUrlsInPool: Object.keys(uniq).length,
      bucketSizesBySource: bucketSizesBySource,
      themeRowsInPool: themeCounts,
      themesWithZeroHits: themesWithZeroHits,
      seenKeysCount: Object.keys(seen).length,
    };
  }

  function buildSearchResult() {
    var fresh = assembleResults(count);
    var allResults;
    if (singleArchive || bulkRecallMode) {
      allResults = (frozenGrid && frozenGrid.length >= count) ? frozenGrid : fresh;
    } else {
      // Multi-archive: do not return the first frozen 48-cell slice if the pool later grew — that locked
      // 3–4 museums in diagnostics while hundreds of rows from other APIs sat in buckets.
      if (fresh.length >= count && resultsSatisfied(fresh)) {
        allResults = fresh;
      } else if (frozenGrid && frozenGrid.length >= count) {
        allResults = frozenGrid;
      } else {
        allResults = fresh;
      }
    }
    // If diversity rules / caps left assembly empty while the pool has rows, still return a preview grid
    // (Discover streamed these via partials; an empty `done` was wiping the client UI).
    var _tbFallback = totalBuckets();
    if ((!allResults || !allResults.length) && _tbFallback > 0 && typeof assembler.flatPreviewRows === 'function') {
      try {
        var _prev = assembler.flatPreviewRows(Math.min(count, _tbFallback));
        if (_prev && _prev.length) allResults = _prev;
      } catch (_e) {}
    }
    var finalSrcs = Object.create(null);
    allResults.forEach(function(w) {
      if (!w) return;
      var s = w.source;
      if (s == null || s === '') s = 'Unknown';
      finalSrcs[s] = (finalSrcs[s] || 0) + 1;
    });
    var complete = allResults.length >= count && resultsSatisfied(allResults);
    var _elapsed = Date.now() - _searchT0;
    var _tb = totalBuckets();
    var _distAsm = distinctRecordSourcesInAssembly(allResults);
    var _minDist = (!singleArchive && sourcesToQuery.length > 1) ? minDistinctSourcesForGrid() : null;
    var _roi = computePoolRoiMetrics();
    var incompleteReason = complete ? 'ok' : (allResults.length < count
      ? (wallBudget.stoppedAtFuse ? 'assembledShort_fuse'
        : wallBudget.stoppedAtStagnation ? 'assembledShort_stagnation'
        : 'assembledShort')
      : (wallBudget.stoppedAtDiversityChase ? 'diversityShort_cap' : 'diversityShort'));
    if (!complete) {
      try {
        incompleteReason = refineIncompleteReason(
          incompleteReason,
          searchStats,
          { apiRowsTotal: runDiag.apiRowsTotal, poolAddsFromTasks: runDiag.poolAddsFromTasks },
          !!(wallBudget.stoppedAtFuse || wallBudget.stoppedAtDiversityChase || wallBudget.stoppedAtStagnation || wallBudget.stoppedAtUxWall)
        );
      } catch (_e) {
        /* optional label refinement only — never fail the response */
      }
    }
    var usedFrozenGrid = !!(frozenGrid && frozenGrid.length >= count && allResults === frozenGrid);
    if (!complete) {
      var _never = sourcesToQuery.filter(function(f) { return f && f.name && !fetcherAttempted[f.name]; }).map(function(f) { return f.name; });
      console.log('[doSearch] incomplete', JSON.stringify({
        assembledCount: allResults.length,
        totalBuckets: _tb,
        distinctSourcesInBuckets: distinctSourcesInBuckets(),
        distinctSourcesInAssembly: _distAsm,
        minDistinctSourcesRequired: _minDist,
        fetchersNeverAttempted: _never,
        poolStats: poolStats,
        duplicateRejectApprox: poolStats.duplicateRejectUrl + poolStats.duplicateRejectGlobal + poolStats.duplicateRejectIaDedup + (poolStats.duplicateRejectEuroTitle || 0) + (poolStats.duplicateRejectRecentSession || 0) + (poolStats.duplicateRejectWikimediaArtist || 0) + (poolStats.duplicateRejectAggregatorTitle || 0),
        timedQueryCalls: searchStats.timedQueryCalls,
        timedQueryNonEmpty: searchStats.timedQueryNonEmpty,
        timedQueryTimeouts: searchStats.timedQueryTimeouts,
        timedQueryEmpty: searchStats.timedQueryEmpty,
        timedQueryErrors: searchStats.timedQueryErrors,
        noiseGuardStats: noiseGuardStats.snapshot(),
        elapsedMs: _elapsed,
        timeCapHit: wallBudget.stoppedAtFuse || wallBudget.stoppedAtDiversityChase || wallBudget.stoppedAtStagnation || wallBudget.stoppedAtUxWall,
      }));
    }
    var _neverAtt = sourcesToQuery.filter(function(f) { return f && f.name && !fetcherAttempted[f.name]; }).map(function(f) { return f.name; });
    var _fetcherStats = sourcesToQuery.filter(function(f) { return f && f.name; }).map(function(f) {
      var nm = f.name;
      var q = fetcherQueryStats[nm] || { calls: 0, nonEmpty: 0, empty: 0, timeouts: 0, errors: 0 };
      return {
        fetcher: nm,
        rowsAccepted: fetcherRowsAccepted[nm] || 0,
        lastAcceptedMsAgo: fetcherLastAcceptedAt[nm] ? (Date.now() - fetcherLastAcceptedAt[nm]) : null,
        timedQueryCalls: q.calls,
        timedQueryNonEmpty: q.nonEmpty,
        timedQueryEmpty: q.empty,
        timedQueryTimeouts: q.timeouts,
        timedQueryErrors: q.errors,
      };
    });
    var cooldownsActive = [];
    Object.keys(fetcherCooldownUntil || {}).forEach(function(fn) {
      var until = fetcherCooldownUntil[fn] || 0;
      if (until && Date.now() < until) cooldownsActive.push({ fetcher: fn, msLeft: until - Date.now() });
    });
    var sourcesPrunedCount = Object.keys(fetcherScheduleOmit || {}).length + cooldownsActive.length;
    var effectiveEndgameExitReason = endgameExitReason;
    if (!effectiveEndgameExitReason && wallBudget && wallBudget.stoppedAtNoPotentialNewSource) {
      effectiveEndgameExitReason = 'noPotentialNewSource';
    }
    /** Debug-only fields must never throw — omit on failure so results still return. */
    function tryDebugOptional(label, fn, fallback) {
      try {
        return fn();
      } catch (e) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[doSearch] debug optional failed: ' + label, e && e.message);
        }
        return fallback;
      }
    }
    return {
      results: allResults,
      sources: finalSrcs,
      requestedCount: count,
      complete: complete,
      assembledCount: allResults.length,
      elapsedMs: _elapsed,
      themeCount: keys.length,
      archivesQueried: sourcesToQuery.length,
      fetchersNeverAttempted: !singleArchive ? _neverAtt : [],
      fetcherStats: _fetcherStats,
      poolStats: {
        duplicateRejectUrl: poolStats.duplicateRejectUrl,
        duplicateRejectGlobal: poolStats.duplicateRejectGlobal,
        duplicateRejectIaDedup: poolStats.duplicateRejectIaDedup,
        duplicateRejectEuroTitle: poolStats.duplicateRejectEuroTitle || 0,
        duplicateRejectRecentSession: poolStats.duplicateRejectRecentSession || 0,
        duplicateRejectWikimediaArtist: poolStats.duplicateRejectWikimediaArtist || 0,
        duplicateRejectAggregatorTitle: poolStats.duplicateRejectAggregatorTitle || 0,
        rejectRows: poolStats.rejectRows || null,
        rejectRowsByFetcher: poolStats.rejectRowsByFetcher || null,
      },
      duplicateRejectApprox: poolStats.duplicateRejectUrl + poolStats.duplicateRejectGlobal + poolStats.duplicateRejectIaDedup + (poolStats.duplicateRejectEuroTitle || 0) + (poolStats.duplicateRejectRecentSession || 0) + (poolStats.duplicateRejectWikimediaArtist || 0) + (poolStats.duplicateRejectAggregatorTitle || 0),
      sourceParam: srcRaw,
      totalBuckets: _tb,
      distinctSourcesInBuckets: distinctSourcesInBuckets(),
      distinctSourcesInAssembly: _distAsm,
      minDistinctSourcesRequired: _minDist,
      timeCapHit: !complete && (wallBudget.stoppedAtFuse || wallBudget.stoppedAtDiversityChase || wallBudget.stoppedAtStagnation || wallBudget.stoppedAtUxWall),
      timedQueryCalls: searchStats.timedQueryCalls,
      timedQueryNonEmpty: searchStats.timedQueryNonEmpty,
      timedQueryEmpty: searchStats.timedQueryEmpty,
      timedQueryTimeouts: searchStats.timedQueryTimeouts,
      timedQueryErrors: searchStats.timedQueryErrors,
      noiseGuardStats: noiseGuardStats.snapshot(),
      completionFuseEarlyEndMs: wallBudget.completionFuseEarlyEnd - _searchT0,
      completionFuseLateEndMs: wallBudget.completionFuseLateEnd - _searchT0,
      perThemeBulkPoolDedup: !!perThemeBulkPoolDedup,
      apiHttpTrace: traceApi && apiHttpTrace.length ? apiHttpTrace.slice() : undefined,
      searchProfile: searchProfile,
      incompleteReason: incompleteReason,
      usedFrozenGrid: usedFrozenGrid,
      uniqueUrlsInPool: _roi.uniqueUrlsInPool,
      bucketSizesBySource: _roi.bucketSizesBySource,
      themeRowsInPool: _roi.themeRowsInPool,
      themesWithZeroHits: _roi.themesWithZeroHits,
      themesWithZeroHitsCount: _roi.themesWithZeroHits.length,
      seenKeysCount: _roi.seenKeysCount,
      attemptsByTheme: themeTaskAttempts,
      acceptedByTheme: themeRowsAccepted,
      cooldownsActive: cooldownsActive,
      sourcesPrunedCount: sourcesPrunedCount,
      mandatoryStragglerWavesRun: mandatoryStragglerWavesRun,
      mandatoryStragglerWavesCap: mandatoryStragglerWavesCap,
      endgameExitReason: effectiveEndgameExitReason,
      queryTermAudit: queryTermAudit.slice(),
      sourceCountsByFetcher: mergedSourceCountsForProgress(buckets, sourcesToQuery, { allowWikiCats: allowWikiCats }),
      tasksSkippedDryStreak: runDiag.tasksSkippedDryStreak,
      taskIngestTotals: {
        apiRows: runDiag.apiRowsTotal,
        poolAdds: runDiag.poolAddsFromTasks,
        pipelineLossApprox: Math.max(0, runDiag.apiRowsTotal - runDiag.poolAddsFromTasks),
      },
      ingestByFetcher: runDiag.ingestByFetcher,
      termQueryStats: summarizeTermQueryStats(),
      phasePoolGrowth: phasePoolGrowth,
      apiHttpStatusSummary: apiHttpStatusAggregate.byStatus && Object.keys(apiHttpStatusAggregate.byStatus).length
        ? {
          byStatus: apiHttpStatusAggregate.byStatus,
          byHost: apiHttpStatusAggregate.byHost,
        }
        : null,
      apiHttpTraceSummary: tryDebugOptional('apiHttpTraceSummary', function() {
        return summarizeApiHttpTrace(traceApi ? apiHttpTrace : null);
      }, null),
    };
  }

  function doneResult() {
    flushPartialStreamNow();
    if (_partialStreamPumpIv) {
      try { clearInterval(_partialStreamPumpIv); } catch (e) {}
      _partialStreamPumpIv = null;
    }
    setBulkDesperateRelax(false);
    if (traceApi) clearApiDebugSink();
    setSearchAbortSignal(null);
    if (_runAbortTimer) {
      try { clearTimeout(_runAbortTimer); } catch (e) {}
      _runAbortTimer = null;
    }
    return buildSearchResult();
  }

  /** Push new pool rows to SSE only — never call assembleResults (that ran after every row and blocked the loop for large pools). */
  function flushStreamPartials() {
    if (totalBuckets() === 0) return;
    backfillStreamRowsForPartialIfNeeded();
    if (lastPartialLen > streamRowsInOrder.length) lastPartialLen = 0;
    lastPartialLen = Math.min(lastPartialLen, streamRowsInOrder.length);
    if (!onPartial) return;
    var round = 0;
    var streamCap;
    var pending;
    var take;
    var deltaStream;
    var ack;
    while (round < STREAM_PARTIAL_SYNC_ROUNDS) {
      streamCap = streamRowsInOrder.length;
      pending = streamCap - lastPartialLen;
      if (pending <= 0) return;
      take = Math.min(STREAM_PARTIAL_BITE, pending);
      deltaStream = streamRowsInOrder.slice(lastPartialLen, lastPartialLen + take);
      if (deltaStream.length === 0) return;
      try {
        ack = onPartial(deltaStream);
        if (typeof ack === 'number' && ack >= 0 && Number.isFinite(ack)) {
          lastPartialLen = ack;
        }
      } catch (e) {
        if (typeof console !== 'undefined' && console.error) console.error('[doSearch] onPartial failed', e);
        return;
      }
      round++;
    }
    if (lastPartialLen < streamRowsInOrder.length) {
      setImmediate(function() {
        try {
          flushStreamPartials();
        } catch (e2) {
          if (typeof console !== 'undefined' && console.error) console.error('[doSearch] flushStreamPartials drain', e2);
        }
      });
    }
  }

  /** @returns {boolean} true when resultsSatisfied (same bar as final `done`) — caller may return doneResult() */
  function emitPartialIfBetter() {
    if (totalBuckets() === 0) return false;
    flushPartialStreamNow();
    var partial = [];
    var fullAndDiverse = false;
    try {
      partial = assembleResults(count);
      if (partial.length === 0 && totalBuckets() > 0 && typeof assembler.flatPreviewRows === 'function') {
        partial = assembler.flatPreviewRows(Math.min(count, totalBuckets()));
      }
      fullAndDiverse = resultsSatisfied(partial);
      if (fullAndDiverse) {
        if (singleArchive || bulkRecallMode || multiArchiveOkToShortCircuit()) {
          frozenGrid = partial.slice();
        }
        if (onGridReady && !_gridReadyEmitted) {
          _gridReadyEmitted = true;
          onGridReady(buildSearchResult());
        }
      }
    } catch (e) {
      if (typeof console !== 'undefined' && console.error) console.error('[doSearch] emitPartialIfBetter assembly', e);
    }
    return fullAndDiverse;
  }

  if (onPartial) {
    _partialStreamPumpIv = setInterval(function() {
      if (totalBuckets() <= 0) return;
      try {
        flushPartialStreamNow();
      } catch (e) {
        if (typeof console !== 'undefined' && console.error) console.error('[doSearch] partial pump', e);
      }
    }, 16);
  }

  var stopEarly = false;
  var skipP2AndLR = false;

  // Wikimedia categories: merge each fetch as it settles (parallel with P1/P2/LR), not in one batch after saturation.
  function mergeOneWikimediaCategoryResult(cr) {
    if (!allowWikiCats || !cr || !cr.ct) return;
    cr.set.forEach(function(w) {
      w._fromCommonsCategoryTheme = true;
      bucketAdd(w, cr.ct, null, true, { name: 'fetchWikimediaCategory' });
    });
    if (emitPartialMaybeShortcutSearch()) stopEarly = true;
    if (shouldSkipP2LrBecauseGridDone() && multiArchiveOkToShortCircuit()) skipP2AndLR = true;
  }
  // Lower concurrency when few themes so P1/LR museum tasks interleave with Commons category merges.
  var _catConc = (N > 8 && !sectionQuick) ? 1 : (fewThemes || sectionQuick) ? 4 : 3;
  var catResultsPromise = withConcurrency(catFetches, _catConc, undefined, function(_ix, cr) {
    mergeOneWikimediaCategoryResult(cr);
  });
  catResultsPromise.catch(function() {});

  async function runTasksChunked(taskFns, concurrency, chunkSize) {
    for (var c = 0; c < taskFns.length; c += chunkSize) {
      // Do not abort the remaining chunk queue while the unique pool is still short of `count` unless the
      // absolute wall has fired — otherwise partial pools (28/48) when allowMoreApiWork desyncs or mis-fires.
      if (!allowMoreApiWork()) {
        if (wallBudget.stoppedAtStagnation) return false;
        var snapChunk = peekAssemblyState();
        var needMoreForSize = snapChunk.tb < count || snapChunk.len < count;
        if (!needMoreForSize) {
          return false;
        }
        var gridStillShort = !snapChunk.sat;
        if (!singleArchive && !allSourcesHaveHadAttempt()) {
          if (!(bulkRecallMode && snapChunk.len >= count && snapChunk.sat)) gridStillShort = true;
        }
        if (bulkRecallMode && !singleArchive && Date.now() < Math.min(wallBudget.allowWorkAbsoluteEnd, wallBudget.uxHardEnd)) {
          pool.markAssemblyCacheDirty();
          if (assembleResults(count).length < count) gridStillShort = true;
        }
        if (gridStillShort && Date.now() < Math.min(wallBudget.allowWorkAbsoluteEnd, wallBudget.uxHardEnd) && (singleArchive || !bulkPastSaturationWall())) {
          /* keep scheduling chunks — do not trust allowMoreApiWork alone if snapshot says we're short */
        } else {
          return false;
        }
      }
      await withConcurrency(taskFns.slice(c, c + chunkSize), concurrency, shouldAbortTasks);
      if (emitPartialMaybeShortcutSearch()) return true;
    }
    return false;
  }

  /** Shared context for extracted phase modules (getters/setters for flags cat-merge may flip). */
  var phaseCtx = {
    get stopEarly() { return stopEarly; },
    set stopEarly(v) { stopEarly = v; },
    get skipP2AndLR() { return skipP2AndLR; },
    set skipP2AndLR(v) { skipP2AndLR = v; },
    bulkRecallMode: bulkRecallMode,
    singleArchive: singleArchive,
    sectionQuick: sectionQuick,
    N: N,
    gridAssemblyFull: gridAssemblyFull,
    wallBudget: wallBudget,
    reshuffleRotSources: reshuffleRotSources,
    sourcesForTheme: sourcesForTheme,
    sourcesToQuery: sourcesToQuery,
    keys: keys,
    shuffle: shuffle,
    sampler: sampler,
    makeTask: makeTask,
    P1_PASS_CAP: P1_PASS_CAP,
    fetchN_P1: fetchN_P1,
    CONCURRENCY: CONCURRENCY,
    runTasksChunked: runTasksChunked,
    withConcurrency: withConcurrency,
    shouldAbortTasks: shouldAbortTasks,
    allowMoreApiWork: allowMoreApiWork,
    peekAssemblyState: peekAssemblyState,
    emitPartialMaybeShortcutSearch: emitPartialMaybeShortcutSearch,
  };
  Object.assign(phaseCtx, {
    phasePlan: phasePlan,
    LATTICE_WAVES: LATTICE_WAVES,
    P1_ROUNDS: P1_ROUNDS,
    P1_TERMS_PER_ROUND: P1_TERMS_PER_ROUND,
    P2_ENABLED: P2_ENABLED,
    LR_ROUNDS_USE: LR_ROUNDS_USE,
    lrThemeSkipAt: lrThemeSkipAt,
    needPerTheme: needPerTheme,
    count: count,
    ultraFocus: ultraFocus,
    microFocus: microFocus,
    fewThemes: fewThemes,
    fewMultiWide: !!fewMultiWide,
    continuation: continuation,
    discoverProfile: discoverProfile,
    multiWideChunk: multiWideChunk,
    chunkSzMicroMulti: chunkSzMicroMulti,
    P1_CAP: P1_CAP,
    LR_CAP: LR_CAP,
    fetchN: fetchN,
    maxTotal: maxTotal,
    pool: pool,
    assembleResults: assembleResults,
    themeCount: themeCount,
    multiArchiveOkToShortCircuit: multiArchiveOkToShortCircuit,
    resultsSatisfied: resultsSatisfied,
    shouldSkipP2LrBecauseGridDone: shouldSkipP2LrBecauseGridDone,
    searchHardOverBudget: searchHardOverBudget,
    extendHardBudgetOnce: extendHardBudgetOnce,
    totalBuckets: totalBuckets,
    distinctSourcesInBuckets: function() {
      return assembler.distinctSourcesInBuckets();
    },
    assembledShortOfCount: assembledShortOfCount,
    THEMES: THEMES,
    resetFetcherDryAdds: function() {
      var ks = Object.keys(fetcherConsecutiveDryAdds);
      for (var _ri = 0; _ri < ks.length; _ri++) fetcherConsecutiveDryAdds[ks[_ri]] = 0;
      var tks = Object.keys(fetcherThemeDryAdds);
      for (var _rti = 0; _rti < tks.length; _rti++) fetcherThemeDryAdds[tks[_rti]] = 0;
    },
  });

  async function runMandatoryStragglersIfNeeded() {
    if (mandatoryStragglerRan) return;
    if (singleArchive) return;
    if (!assembledShortOfCount()) return;
    var wavesRun = await runMandatoryStragglerWaves({
      singleArchive: singleArchive,
      bulkRecallMode: bulkRecallMode,
      keys: keys,
      count: count,
      wallBudget: wallBudget,
      pool: pool,
      searchT0: _searchT0,
      sourcesToQuery: sourcesToQuery,
      fetcherAttempted: fetcherAttempted,
      fetcherHasAnyBucket: fetcherHasAnyBucket,
      assembleResults: assembleResults,
      resultsSatisfied: resultsSatisfied,
      distinctRecordSourcesInAssembly: distinctRecordSourcesInAssembly,
      minDistinctSourcesForGrid: minDistinctSourcesForGrid,
      bulkPastSaturationWall: bulkPastSaturationWall,
      ensureBulkSaturationClock: ensureBulkSaturationClock,
      LR_CAP: LR_CAP,
      fetchN: fetchN,
      CONCURRENCY: CONCURRENCY,
      shouldAbortTasks: shouldAbortTasks,
      makeTask: makeTask,
      sampler: sampler,
      riskPolicy: riskPolicy,
      emitPartialIfBetter: emitPartialIfBetter,
      setRelaxMultiFill: function(v) { relaxMultiFill = v; },
      setEndgameExitReason: function(r) { endgameExitReason = r; },
      setMandatoryStragglerStats: function(run, cap) {
        mandatoryStragglerWavesRun = run;
        mandatoryStragglerWavesCap = cap;
      },
      allowMoreApiWork: allowMoreApiWork,
    });
    mandatoryStragglerRan = !!wavesRun;
  }

  var _tbPhase = totalBuckets();
  if (await runSeedPhase(phaseCtx)) return doneResult();
  phasePoolGrowth.afterSeed = totalBuckets() - _tbPhase;
  _tbPhase = totalBuckets();

  if (await runFillPhase(phaseCtx)) return doneResult();
  phasePoolGrowth.afterPass1 = totalBuckets() - _tbPhase;
  _tbPhase = totalBuckets();

  // Reserve part of the UX wall for rescue before P2/LR and saturation can spend the whole run.
  // Recent section-wide failures still ended with mandatoryStragglerWavesRun=0, meaning endgame never
  // got a timeslice even though every archive had been attempted and the pool was still short.
  if (
    !singleArchive &&
    (sectionQuick || fewMultiWide) &&
    assembledShortOfCount()
  ) {
    await runMandatoryStragglersIfNeeded();
  }

  if (stopEarly && gridAssemblyFull() && multiArchiveOkToShortCircuit()) return doneResult();

  if (singleArchive && !peekAssemblyState().sat) {
    extendHardBudgetOnce(16000);
  }
  // Multi-archive: give P2/LR time after P1 without reintroducing open-ended +130s extensions.
  if (!singleArchive && !peekAssemblyState().sat) {
    var _p2Tail = riskPolicy.p2TailMs;
    var _nextHard = Math.max(wallBudget.hardUntil, Date.now() + _p2Tail);
    wallBudget.hardUntil = Math.min(_nextHard, wallBudget.uxHardEnd);
    _hardUntil = wallBudget.hardUntil;
  }

  if (searchHardOverBudget() && shouldSkipP2LrBecauseGridDone()) skipP2AndLR = true;

  if (await runTopUpPhase(phaseCtx)) return doneResult();
  phasePoolGrowth.afterPass2LastResort = totalBuckets() - _tbPhase;
  _tbPhase = totalBuckets();

  // Start mandatory rescue before the saturation phases can consume the remaining UX budget.
  // In failing section-wide runs, pre/post-cat loops were reaching the 60s wall first, leaving
  // mandatoryStragglerWavesRun at 0 and the grid stuck short despite many untouched archives.
  if (
    !singleArchive &&
    assembledShortOfCount()
  ) {
    await runMandatoryStragglersIfNeeded();
  }

  // Cat-merge callbacks may set skip/stop from a snapshot before dedupe — clear only while assembly still needs rows/satisfaction.
  pool.markAssemblyCacheDirty();
  if (!singleArchive && assembledShortOfCount()) {
    skipP2AndLR = false;
    stopEarly = false;
  }

  _tbPhase = totalBuckets();
  var _satPre = await runSaturationPreCatPhases({
    singleArchive: singleArchive,
    bulkRecallMode: bulkRecallMode,
    sectionQuick: sectionQuick,
    wideMultiTightOrchestration: wideMultiTightOrchestration,
    keys: keys,
    count: count,
    wallBudget: wallBudget,
    pool: pool,
    fetchN: fetchN,
    LR_CAP: LR_CAP,
    CONCURRENCY: CONCURRENCY,
    maxTotal: maxTotal,
    peekAssemblyState: peekAssemblyState,
    totalBuckets: totalBuckets,
    allowMoreApiWork: allowMoreApiWork,
    emitPartialMaybeShortcutSearch: emitPartialMaybeShortcutSearch,
    doneResult: doneResult,
    syncHardUntil: syncHardUntil,
    setRelaxMultiFill: function(v) { relaxMultiFill = v; },
    setDesperateMode: function(v) { desperateMode = v; },
    syncBulkDesperateRelax: syncBulkDesperateRelax,
    sampler: sampler,
    sourcesToQuery: sourcesToQuery,
    shuffle: shuffle,
    pinInternetArchiveLastOn: pinInternetArchiveLastOn,
    nextQuerySeq: nextQuerySeq,
    emitQueryStart: emitQueryStart,
    fetchRijks: fetchRijks,
    timedQueryInstrumented: timedQueryInstrumented,
    bucketAdd: bucketAdd,
    emitProgress: emitProgress,
    runTasksChunked: runTasksChunked,
    withConcurrency: withConcurrency,
    shouldAbortTasks: shouldAbortTasks,
    assembledShortOfCount: assembledShortOfCount,
    bulkPastSaturationWall: bulkPastSaturationWall,
    ensureBulkSaturationClock: ensureBulkSaturationClock,
    sourcesForTheme: sourcesForTheme,
    sourcesForThemeZeroBucketFirst: sourcesForThemeZeroBucketFirst,
    reshuffleRotSources: reshuffleRotSources,
    fetcherHasAnyBucket: fetcherHasAnyBucket,
    makeTask: makeTask,
  });
  phasePoolGrowth.afterSaturationPre = totalBuckets() - _tbPhase;
  _tbPhase = totalBuckets();
  if (_satPre) return _satPre;

  // Do not leave mandatory straggler waves until after category resolution when the UX wall is close.
  // In short interactive section runs, waiting for that tail meant the endgame often started too late
  // to run at all, even when all archives had already been attempted and the grid was still short.
  var _elapsedForStragglers = Date.now() - _searchT0;
  var _stragglerEarlyStartMs = Math.min(30000, Math.floor(cfg.uxSearchWallMs * 0.5));
  if (
    !singleArchive &&
    assembledShortOfCount() &&
    (_elapsedForStragglers >= _stragglerEarlyStartMs || Date.now() + 15000 >= wallBudget.uxHardEnd)
  ) {
    await runMandatoryStragglersIfNeeded();
  }

  await catResultsPromise.catch(function(){});

  _tbPhase = totalBuckets();
  var _satPost = await runSaturationPostCatPhases({
    singleArchive: singleArchive,
    bulkRecallMode: bulkRecallMode,
    sectionQuick: sectionQuick,
    wideMultiTightOrchestration: wideMultiTightOrchestration,
    keys: keys,
    count: count,
    wallBudget: wallBudget,
    pool: pool,
    fetchN: fetchN,
    LR_CAP: LR_CAP,
    CONCURRENCY: CONCURRENCY,
    assembleResults: assembleResults,
    resultsSatisfied: resultsSatisfied,
    bulkPastSaturationWall: bulkPastSaturationWall,
    ensureBulkSaturationClock: ensureBulkSaturationClock,
    setRelaxMultiFill: function(v) { relaxMultiFill = v; },
    setDesperateMode: function(v) { desperateMode = v; },
    syncBulkDesperateRelax: syncBulkDesperateRelax,
    sampler: sampler,
    sourcesToQuery: sourcesToQuery,
    shuffle: shuffle,
    reshuffleRotSources: reshuffleRotSources,
    sourcesForTheme: sourcesForTheme,
    sourcesForThemeZeroBucketFirst: sourcesForThemeZeroBucketFirst,
    makeTask: makeTask,
    emitPartialMaybeShortcutSearch: emitPartialMaybeShortcutSearch,
    doneResult: doneResult,
    runTasksChunked: runTasksChunked,
    withConcurrency: withConcurrency,
    shouldAbortTasks: shouldAbortTasks,
    allowMoreApiWork: allowMoreApiWork,
  });
  phasePoolGrowth.afterSaturationPost = totalBuckets() - _tbPhase;
  _tbPhase = totalBuckets();
  if (_satPost) return _satPost;

  console.log('Buckets:', Object.keys(buckets).map(function(s){
    return s.split(' ')[0]+'('+buckets[s].length+')';
  }).join(' ') || 'EMPTY');

  _tbPhase = totalBuckets();
  await runMandatoryStragglersIfNeeded();
  phasePoolGrowth.afterFinalStragglers = totalBuckets() - _tbPhase;

  pool.markAssemblyCacheDirty();
  var _assembledFinalLen = assembleResults(count).length;
  console.log('[doSearch] stats', JSON.stringify({
    timedQueryCalls: searchStats.timedQueryCalls,
    timedQueryNonEmpty: searchStats.timedQueryNonEmpty,
    timedQueryTimeouts: searchStats.timedQueryTimeouts,
    timedQueryErrors: searchStats.timedQueryErrors,
    timedQueryEmpty: searchStats.timedQueryEmpty,
    poolStats: poolStats,
    duplicateRejectApprox: poolStats.duplicateRejectUrl + poolStats.duplicateRejectGlobal + poolStats.duplicateRejectIaDedup + (poolStats.duplicateRejectEuroTitle || 0) + (poolStats.duplicateRejectRecentSession || 0) + (poolStats.duplicateRejectWikimediaArtist || 0) + (poolStats.duplicateRejectAggregatorTitle || 0),
    noiseGuardStats: noiseGuardStats.snapshot(),
    assembledLen: _assembledFinalLen,
    totalBuckets: totalBuckets(),
  }));

  var out = doneResult();
  console.log('FINAL:', JSON.stringify(out.sources));
  return out;
}

module.exports = { doSearch };
