'use strict';
const { THEMES, MUST_MATCH, WIKIMEDIA_CATEGORIES } = require('../config/themes');
const {
  shuffle, cleanUrl,
  fetchMet, fetchChicago, fetchCleveland, fetchHarvard, fetchWellcome, fetchRijks,
  fetchWikimedia, fetchWikimediaCategory, fetchDPLA, fetchNGA, fetchEuropeana,
  fetchWalters, fetchBHL, fetchFlickrCommons, fetchSmithsonian, fetchMIA, fetchSMK,
  fetchDigitalNZ, fetchScienceHistory, fetchPolona, fetchBSB, fetchFinna,
  fetchRISD, fetchOpenverse, fetchInternetArchive, setBulkDesperateRelax,
  setApiDebugSink, clearApiDebugSink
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
async function doSearch({ themes: keys, count, source: src, onProgress, onPartial, onGridReady, traceApi: traceApiOpt, recentUrlKeys: recentUrlKeysOpt }) {
  var sampler = new TermSampler({ shuffle: shuffle, keys: keys });
  sampler.reset();
  count = Math.max(1, Math.min(96, parseInt(count, 10) || 24));
  var srcRaw = (src == null || src === '') ? 'all' : String(src).trim();
  if (!keys || !keys.length) {
    return { results: [], sources: {}, requestedCount: count, complete: false, themeCount: 0, archivesQueried: 0, sourceParam: srcRaw };
  }

  noiseGuardStats.reset();
  var runSalt = ((Date.now() & 0xffffffff) ^ (Math.random() * 0x100000000 | 0)) >>> 0;
  var recentUrlSet = null;
  if (recentUrlKeysOpt instanceof Set && recentUrlKeysOpt.size) {
    recentUrlSet = recentUrlKeysOpt;
  } else if (Array.isArray(recentUrlKeysOpt) && recentUrlKeysOpt.length) {
    recentUrlSet = new Set(recentUrlKeysOpt.filter(Boolean));
  }

  /** Fetcher cooldowns (ms since epoch) keyed by fn.name. */
  var fetcherCooldownUntil = Object.create(null);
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
  // Always listen for API status codes so we can back off on 429/403 even when not tracing.
  // Only retain a rolling trace when explicitly enabled.
    clearApiDebugSink();
    setApiDebugSink(function(ev) {
    if (!ev) return;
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
      'collectionapi.metmuseum.org': 'fetchMet',
      'api.wellcomecollection.org': 'fetchWellcome',
      'openaccess-api.clevelandart.org': 'fetchCleveland',
      'api.smk.dk': 'fetchSMK',
      'search.artsmia.org': 'fetchMIA',
      'api.europeana.eu': 'fetchEuropeana',
      'archive.org': 'fetchInternetArchive',
      'api.finna.fi': 'fetchFinna',
      'www.rijksmuseum.nl': 'fetchRijks',
    };
    var fnName = ev.host && HOST_TO_FETCHER[ev.host] ? HOST_TO_FETCHER[ev.host] : null;
    if (fnName && (ev.status === 429 || ev.status === 403 || ev.status === 400 || ev.status === 422 || ev.status >= 500)) {
      var cdMs = 0;
      if (ev.status === 429) {
        cdMs = 90000;
        applyCooldownToBackendFamily(fnName, now + cdMs);
      } else if (ev.status === 403) {
        cdMs = 15 * 60000;
        applyCooldownToBackendFamily(fnName, now + cdMs);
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
    fetchWikimedia, fetchDPLA, fetchNGA, fetchEuropeana, fetchWalters,
    fetchFlickrCommons, fetchSmithsonian, fetchMIA, fetchSMK, fetchDigitalNZ,
    fetchScienceHistory, fetchPolona, fetchBSB, fetchBHL
  ];
  shuffle(ALL_SOURCES);
  // Responsive JSON APIs first; IA / Europeana / some aggregators often tail latency — run them last.
  var FAST_SOURCE_ORDER = [
    fetchMet, fetchWikimedia, fetchCleveland, fetchChicago, fetchRijks, fetchMIA,
    fetchFlickrCommons, fetchSMK, fetchPolona, fetchInternetArchive,
    fetchNGA, fetchSmithsonian, fetchHarvard, fetchWalters, fetchDPLA,
    fetchBHL, fetchWellcome, fetchOpenverse, fetchFinna, fetchRISD,
    fetchScienceHistory, fetchDigitalNZ, fetchBSB, fetchEuropeana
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
    rijks: fetchRijks, wikimedia: fetchWikimedia, dpla: fetchDPLA,
    nga: fetchNGA, europeana: fetchEuropeana, walters: fetchWalters,
    flickr: fetchFlickrCommons, smithsonian: fetchSmithsonian, mia: fetchMIA,
    smk: fetchSMK, digitalnz: fetchDigitalNZ, sciencehistory: fetchScienceHistory,
    polona: fetchPolona, bsb: fetchBSB, bhl: fetchBHL
  };

  var sourcesToQuery;
  if (!srcRaw || srcRaw === 'all') {
    sourcesToQuery = ALL_SOURCES;
  } else {
    var srcParts = srcRaw.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    var picked = [];
    var srcSeen = {};
    srcParts.forEach(function(k) {
      if (k === 'all') return;
      if (SOURCE_MAP[k] && !srcSeen[k]) {
        srcSeen[k] = true;
        picked.push(SOURCE_MAP[k]);
      }
    });
    sourcesToQuery = picked.length ? picked : ALL_SOURCES;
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
  });
  var fewThemes = cfg.fewThemes;
  var sectionQuick = cfg.sectionQuick;
  var fewMultiWide = cfg.fewMultiWide;
  var wideMultiTightOrchestration = cfg.wideMultiTightOrchestration;
  var riskProfile = cfg.riskProfile;
  var riskPolicy = cfg.riskPolicy;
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
  if (!singleArchive && microFocus && !bulkRecallMode) {
    if (ultraFocus) {
      P1_ROUNDS = Math.min(2, P1_ROUNDS);
      P1_TERMS_PER_ROUND = Math.min(count <= 12 ? 2 : 3, P1_TERMS_PER_ROUND);
      LR_ROUNDS_USE = Math.min(count <= 12 ? 3 : 4, LR_ROUNDS_USE);
      fetchN_P1 = Math.min(fetchN_P1, 88);
      wikiTimedQueryCap = Math.min(wikiTimedQueryCap, 48000);
      P1_PASS_CAP = Math.min(P1_PASS_CAP, 6500);
      P1_CAP = Math.min(P1_CAP, 7500);
      LR_CAP = Math.min(LR_CAP, 10000);
    } else {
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
      if (!fetcherAttempted[sourcesToQuery[ai].name]) return false;
    }
    return true;
  }
  function currentAssemblyDistinctSources() {
    return distinctRecordSourcesInAssembly(assembleResults(count));
  }
  /** Single-archive and true bulk may exit as soon as the grid is satisfied. Other multi-archive runs must not
   * `return doneResult` after the first satisfied partial — that skipped most P1/P2/LR tasks and left fetchersNeverAttempted long (see diagnostics).
   * Section-quick (9–56 themes) and few-multi-wide (3–8): allow exit when the grid is already length + diversity satisfied — otherwise one fast
   * museum (e.g. AIC) monopolizes and we never try other archives. Smaller multi picks without those flags still rotate until every fetcher has been attempted. */
  function multiArchiveOkToShortCircuit() {
    if (singleArchive) return true;
    if (bulkRecallMode) return true;
    if (sectionQuick && gridAssemblyFull()) {
      var minShortCircuitSources = sourcesToQuery.length >= 6 ? 3 : 2;
      if (!allSourcesHaveHadAttempt()) return false;
      return currentAssemblyDistinctSources() >= minShortCircuitSources;
    }
    if (fewMultiWide && gridAssemblyFull()) {
      if (!allSourcesHaveHadAttempt()) return false;
      return currentAssemblyDistinctSources() >= 2;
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
    if (bulkRecallMode && !singleArchive) {
      // Queued / slow JSON sources used to get 120–150s floors → dozens of concurrent slots each burning
      // well past capMs and stretching section-wide searches to minutes. Keep a modest cushion only.
      if (qn === 'fetchWikimedia' || qn === 'fetchWikimediaCategory' || qn === 'fetchSmithsonian') {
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
      } else if (qn === 'fetchWikimedia' || qn === 'fetchWikimediaCategory' || qn === 'fetchSmithsonian') {
        if (microFocus) {
          wallMs = Math.min(78000, Math.max(capMs, 18000));
        } else if (sectionQuick) {
          wallMs = Math.min(40000, Math.max(capMs, 10000));
        } else if (wideMultiTightOrchestration) {
          // fewMultiWide (3–8 themes) used the else branch → 150–240s floors × many empty wiki tasks → 5+ minute runs.
          wallMs = Math.min(68000, Math.max(capMs, 16000));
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
      } else if (wideMultiTightOrchestration && (
        qn === 'fetchInternetArchive'
        || qn === 'fetchEuropeana'
        || qn === 'fetchOpenverse'
        || qn === 'fetchHarvard'
        || qn === 'fetchBHL'
      )) {
        wallMs = Math.min(52000, Math.max(capMs, 16000));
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
      var settled = false;
      var timer = setTimeout(function() {
        if (!settled) {
          settled = true;
          markFetcherAttempted(fn);
          bumpFetcherQueryStat(qn, 'timeout');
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
            searchStats.timedQueryNonEmpty++;
          } else {
            bumpFetcherQueryStat(qn, 'empty');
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
    sectionQuickSystematic: !bulkRecallMode && !singleArchive && sectionQuick,
  });
  sampler.setKeys(keys);
  if (!singleArchive && (bulkRecallMode || fewThemes || sectionQuick)) {
    sampler.initBulkSystematicTerms(keys);
    sampler.randomizeBulkCursors();
  }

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
  var fetcherScheduleOmit = Object.create(null);
  function shouldOmitFetcherFromRing(fn) {
    if (!fn || !fn.name) return false;
    if (relaxMultiFill || desperateMode || wallBudget.lateSaturationPhase) return false;
    var cd = fetcherCooldownUntil[fn.name] || 0;
    // Backend-family cooldowns should not prevent a source from getting its first attempt in the run.
    // Otherwise one failing alias can starve several sibling fetchers to 0 calls.
    if (cd && Date.now() < cd) {
      if (sectionQuick || fewMultiWide) return false;
      return !!fetcherAttempted[fn.name];
    }
    // Wide multi-archive: once a source has stayed globally dry for several attempts and has never
    // produced a row in this run, stop rotating it through every theme.
    if (!singleArchive && wideMultiTightOrchestration && !sectionQuick) {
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

  var pool = new BucketPool({
    singleArchive: singleArchive,
    primaryFetcher: primaryFetcher,
    perThemeBulkPoolDedup: perThemeBulkPoolDedup,
    skipGlobalUrlDedup: skipGlobalUrlDedup,
    count: count,
    microFocus: microFocus,
    fewThemes: fewThemes || sectionQuick,
    bucketCapPerSource: bucketCapPerSource,
    bulkRecallMode: bulkRecallMode,
    historicalThemes: HISTORICAL_THEMES,
    recentUrlKeys: recentUrlSet,
    getRelaxFlags: function() {
      return { relaxMultiFill: relaxMultiFill, desperateMode: desperateMode };
    },
  });
  var buckets = pool.buckets;
  var seen = pool.seen;
  var poolStats = pool.poolStats;

  function bucketAdd(w, themeKey, term, skipRelevance, fetcherFn) {
    var before = pool.totalBuckets();
    if (fetcherFn && fetcherFn.name) w._fetcherName = fetcherFn.name;
    pool.add(w, themeKey, term, skipRelevance);
    if (fetcherFn && fetcherFn.name && pool.totalBuckets() > before) {
      fetcherContributed[fetcherFn.name] = true;
    }
  }
  function totalBuckets() {
    return pool.totalBuckets();
  }
  function themeCount(k) {
    return pool.themeCount(k);
  }

  // ── Wikimedia category fetches — started in background ──────────────────
  // When the user picks a single non-Wikimedia archive, skip category merges so we
  // do not mark the run "satisfied" from Commons and skip Met/LR passes.
  var catFetches = [];
  var allowWikiCats = srcRaw === 'all' || srcRaw.split(',').map(function(s) { return s.trim(); }).indexOf('wikimedia') !== -1;
  for (var catTheme in WIKIMEDIA_CATEGORIES) {
    if (!allowWikiCats) break;
    if (keys.indexOf(catTheme) !== -1) {
      (function(ct) {
        var cats = WIKIMEDIA_CATEGORIES[ct].slice(0, (N > 8 && !sectionQuick) ? 1 : veryFewThemes ? 8 : fewThemes ? 5 : sectionQuick ? 5 : 3);
        cats.forEach(function(cat) {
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

  var progress = createSearchProgress({
    onProgress: onProgress,
    searchT0: _searchT0,
    getBuckets: function() { return buckets; },
    sourcesToQuery: sourcesToQuery,
    allowWikiCats: allowWikiCats,
    totalBuckets: totalBuckets,
    THEMES: THEMES,
    queryTermAuditMax: 260,
  });
  var queryTermAudit = progress.queryTermAudit;
  var nextQuerySeq = progress.nextQuerySeq;
  var emitQueryStart = progress.emitQueryStart;
  var emitProgress = progress.emitProgress;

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
  function sourcesForTheme(k) {
    var base = sourceRing.sourcesForTheme(k);
    var elapsed = Date.now() - _searchT0;
    // Fast-first staging is kept only for true bulk/few-theme-wide runs.
    // Section-wide searches were exhausting their UX wall before the full source set rotated in.
    if (!singleArchive && !microFocus && !relaxMultiFill && !desperateMode && !wallBudget.lateSaturationPhase) {
      var wideMulti = bulkRecallMode || (N >= 3 && N <= 8);
      if (wideMulti && elapsed < 12000 && totalBuckets() < Math.max(count * 1.1, count + 12)) {
        var limit = (N >= 96) ? 10 : (N >= 40) ? 12 : (N >= 16) ? 14 : 16;
        var keepByName = Object.create(null);
        for (var fi = 0; fi < FAST_SOURCE_ORDER.length && Object.keys(keepByName).length < limit; fi++) {
          if (FAST_SOURCE_ORDER[fi] && FAST_SOURCE_ORDER[fi].name) keepByName[FAST_SOURCE_ORDER[fi].name] = true;
        }
        var staged = base.filter(function(fn) { return fn && fn.name && keepByName[fn.name]; });
        if (staged.length >= Math.min(6, base.length)) base = staged;
      }
    }
    // Once the run has some evidence, strongly prefer sources that are producing for this theme,
    // then sources that are producing anywhere in this run, and demote dry/global-dead sources.
    if (!singleArchive && wideMultiTightOrchestration && elapsed >= 8000 && base.length > 1) {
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
          var wikiBonus = (name === 'fetchWikimedia' || name === 'fetchWikimediaCategory') ? 8 : 0;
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
      // If this theme is still empty after several attempts, stop fanning it out across dead/global-empty
      // sources and stick to proven producers plus Wikimedia.
      var themeAcc = themeRowsAccepted[k] || 0;
      var themeAtt = themeTaskAttempts[k] || 0;
      if (themeAcc <= 0 && themeAtt >= Math.max(14, Math.min(22, sourcesToQuery.length * 2)) && elapsed >= 42000 && !sectionQuick) {
        var focused = base.filter(function(fn) {
          if (!fn || !fn.name) return false;
          var name = fn.name;
          var key = name + '::' + k;
          if (name === 'fetchWikimedia' || name === 'fetchWikimediaCategory') return true;
          if ((fetcherThemeRowsAccepted[key] || 0) > 0) return true;
          if ((fetcherRowsAccepted[name] || 0) > 0) return true;
          return false;
        });
        if (focused.length >= Math.min(6, base.length)) base = focused;
      }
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
  });

  var assembler = new PoolAssembler(pool, {
    keys: keys,
    count: count,
    N: N,
    singleArchive: singleArchive,
    bulkRecallMode: bulkRecallMode,
    microFocus: microFocus,
    fewThemes: fewThemes,
    sectionQuick: sectionQuick,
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
    return wallBudget.allowMoreApiWork({
      relaxMultiFill: relaxMultiFill,
      desperateMode: desperateMode,
      singleArchive: singleArchive,
      bulkRecallMode: bulkRecallMode,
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
    });
  }

  function shouldAbortTasks() {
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

  var lastPartialLen = 0;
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
    var usedFrozenGrid = !!(frozenGrid && frozenGrid.length >= count && allResults === frozenGrid);
    if (!complete) {
      var _never = sourcesToQuery.filter(function(f) { return !fetcherAttempted[f.name]; }).map(function(f) { return f.name; });
      console.log('[doSearch] incomplete', JSON.stringify({
        assembledCount: allResults.length,
        totalBuckets: _tb,
        distinctSourcesInBuckets: distinctSourcesInBuckets(),
        distinctSourcesInAssembly: _distAsm,
        minDistinctSourcesRequired: _minDist,
        fetchersNeverAttempted: _never,
        poolStats: poolStats,
        duplicateRejectApprox: poolStats.duplicateRejectUrl + poolStats.duplicateRejectGlobal + poolStats.duplicateRejectIaDedup + (poolStats.duplicateRejectEuroTitle || 0) + (poolStats.duplicateRejectRecentSession || 0),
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
    var _neverAtt = sourcesToQuery.filter(function(f) { return !fetcherAttempted[f.name]; }).map(function(f) { return f.name; });
    var _fetcherStats = sourcesToQuery.map(function(f) {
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
      },
      duplicateRejectApprox: poolStats.duplicateRejectUrl + poolStats.duplicateRejectGlobal + poolStats.duplicateRejectIaDedup + (poolStats.duplicateRejectEuroTitle || 0) + (poolStats.duplicateRejectRecentSession || 0),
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
    };
  }

  function doneResult() {
    setBulkDesperateRelax(false);
    if (traceApi) clearApiDebugSink();
    return buildSearchResult();
  }

  /** @returns {boolean} true when resultsSatisfied (same bar as final `done`) — caller may return doneResult() */
  function emitPartialIfBetter() {
    if (totalBuckets() === 0) return false;
    // Do not shuffle buckets here: shuffling between partials reorders round-robin output and refreshes the UI.
    var partial = assembleResults(count);
    var fullAndDiverse = resultsSatisfied(partial);
    if (fullAndDiverse) {
      if (singleArchive || bulkRecallMode || multiArchiveOkToShortCircuit()) {
        frozenGrid = partial.slice();
      }
      if (onGridReady && !_gridReadyEmitted) {
        _gridReadyEmitted = true;
        onGridReady(buildSearchResult());
      }
    }
    if (onPartial && partial.length > lastPartialLen) {
      lastPartialLen = partial.length;
      onPartial(partial);
    }
    return fullAndDiverse;
  }

  var stopEarly = false;
  var skipP2AndLR = false;

  // Wikimedia categories: merge each fetch as it settles (parallel with P1/P2/LR), not in one batch after saturation.
  function mergeOneWikimediaCategoryResult(cr) {
    if (!allowWikiCats || !cr || !cr.ct) return;
    cr.set.forEach(function(w) {
      bucketAdd(w, cr.ct, null, true, { name: 'fetchWikimediaCategory' });
    });
    if (emitPartialMaybeShortcutSearch()) stopEarly = true;
    if (shouldSkipP2LrBecauseGridDone() && multiArchiveOkToShortCircuit()) skipP2AndLR = true;
  }
  var _catConc = (N > 8 && !sectionQuick) ? 1 : (fewThemes || sectionQuick) ? 8 : 3;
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
    assembledShortOfCount: assembledShortOfCount,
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

  if (await runSeedPhase(phaseCtx)) return doneResult();
  if (await runFillPhase(phaseCtx)) return doneResult();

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
  if (_satPost) return _satPost;

  console.log('Buckets:', Object.keys(buckets).map(function(s){
    return s.split(' ')[0]+'('+buckets[s].length+')';
  }).join(' ') || 'EMPTY');

  await runMandatoryStragglersIfNeeded();

  pool.markAssemblyCacheDirty();
  var _assembledFinalLen = assembleResults(count).length;
  console.log('[doSearch] stats', JSON.stringify({
    timedQueryCalls: searchStats.timedQueryCalls,
    timedQueryNonEmpty: searchStats.timedQueryNonEmpty,
    timedQueryTimeouts: searchStats.timedQueryTimeouts,
    timedQueryErrors: searchStats.timedQueryErrors,
    timedQueryEmpty: searchStats.timedQueryEmpty,
    poolStats: poolStats,
    duplicateRejectApprox: poolStats.duplicateRejectUrl + poolStats.duplicateRejectGlobal + poolStats.duplicateRejectIaDedup + (poolStats.duplicateRejectEuroTitle || 0) + (poolStats.duplicateRejectRecentSession || 0),
    noiseGuardStats: noiseGuardStats.snapshot(),
    assembledLen: _assembledFinalLen,
    totalBuckets: totalBuckets(),
  }));

  var out = doneResult();
  console.log('FINAL:', JSON.stringify(out.sources));
  return out;
}

module.exports = { doSearch };
