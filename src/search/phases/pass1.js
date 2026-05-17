'use strict';

const { withConcurrency } = require('../orchestration/concurrency');
const { isCommonsBackedOnlyArchive } = require('../orchestration/commons-only-archive');

/**
 * Lower = faster / lower latency. Used to float quick-responding sources to the front of the
 * p1tasks array so the concurrency pool picks them up first and the user sees initial results
 * sooner. Slow sources still run — they just don't occupy the earliest concurrency slots.
 */
var _P1_SOURCE_SPEED = {
  fetchEuropeana: 1, fetchRijks: 1, fetchDPLA: 1, fetchWellcome: 1,
  fetchChicago: 1, fetchCleveland: 1, fetchNGA: 1, fetchMIA: 1,
  fetchWalters: 1, fetchSMK: 1, fetchRISD: 1, fetchBrooklyn: 1,
  fetchHarvard: 1, fetchPrinceton: 1, fetchFitzwilliam: 1, fetchNypl: 1, fetchDigitalNZ: 1, fetchTePapa: 1,
  fetchFinna: 1, fetchOpenverse: 1, fetchInternetArchive: 1,
  fetchWikimedia: 2, fetchWikimediaCategory: 2, fetchFlickrCommons: 2,
  fetchBodleian: 2, fetchNationalGalleryUk: 2, fetchTate: 2,
  fetchHeidelberg: 2,
  fetchVatican: 2, fetchScienceHistory: 2, fetchMfa: 2,
  fetchBHL: 2,
  fetchPolona: 3, fetchBSB: 3, fetchMet: 3,
  // IIIF-heavy / often multi-hop — were tier 2 and starved first slots vs true fast APIs (user: 20s no rows).
  fetchYale: 5, fetchGetty: 5, fetchBritishMuseumGetty: 5, fetchHistorypin: 5,
  fetchMDS: 4,
  fetchSmithsonian: 4,
};

/**
 * Round-robin across **all** fetchers (not within speed tiers). Tiered concatenation used to
 * schedule every tier-1 task before any tier-2 — so e.g. Walters could fill early slots for
 * tens of seconds before Wikimedia started, and the progress line showed only 1–2 collections.
 * Lap order follows _P1_SOURCE_SPEED so faster backends still lead each round.
 */
function roundRobinTasksByFetcherSpeed(tasks) {
  if (!tasks || tasks.length < 2) return tasks || [];
  var by = Object.create(null);
  var order = [];
  for (var i = 0; i < tasks.length; i++) {
    var t = tasks[i];
    var k = (t && t._src) ? String(t._src) : '?';
    if (!by[k]) {
      by[k] = [];
      order.push(k);
    }
    by[k].push(t);
  }
  order.sort(function(a, b) {
    var d = (_P1_SOURCE_SPEED[a] || 2) - (_P1_SOURCE_SPEED[b] || 2);
    if (d !== 0) return d;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  var out = [];
  var r = 0;
  var any2 = true;
  while (any2) {
    any2 = false;
    for (var oi = 0; oi < order.length; oi++) {
      var arr = by[order[oi]];
      if (arr && arr.length > r) {
        any2 = true;
        out.push(arr[r]);
      }
    }
    r++;
  }
  return out;
}

/**
 * P1_ROUNDS × per-theme source rotation.
 * @returns {Promise<boolean>} true → caller should `return doneResult()`
 */
async function runPass1Rounds(ctx) {
  var P1_ROUNDS = ctx.P1_ROUNDS;
  var gridAssemblyFull = ctx.gridAssemblyFull;
  var multiArchiveOkToShortCircuit = ctx.multiArchiveOkToShortCircuit;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var keys = ctx.keys;
  var shuffle = ctx.shuffle;
  var sampler = ctx.sampler;
  var sourcesForTheme = ctx.sourcesForTheme;
  var makeTask = ctx.makeTask;
  var P1_PASS_CAP = ctx.P1_PASS_CAP;
  var fetchN_P1 = ctx.fetchN_P1;
  var P1_TERMS_PER_ROUND = ctx.P1_TERMS_PER_ROUND;
  var singleArchive = ctx.singleArchive;
  var bulkRecallMode = ctx.bulkRecallMode;
  var ultraFocus = ctx.ultraFocus;
  var N = ctx.N;
  var sectionQuick = ctx.sectionQuick;
  var fewMultiWide = ctx.fewMultiWide;
  var fewThemes = ctx.fewThemes;
  var chunkSzMicroMulti = ctx.chunkSzMicroMulti;
  var multiWideChunk = ctx.multiWideChunk;
  var microFocus = ctx.microFocus;
  var runTasksChunked = ctx.runTasksChunked;
  var CONCURRENCY = ctx.CONCURRENCY;
  var wallBudget = ctx.wallBudget;
  var peekAssemblyState = ctx.peekAssemblyState;
  var allowMoreApiWork = ctx.allowMoreApiWork;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;

  for (var p1 = 0; p1 < P1_ROUNDS && !ctx.stopEarly; p1++) {
    if (gridAssemblyFull() && multiArchiveOkToShortCircuit()) break;
    reshuffleRotSources();
    var p1tasks = [];
    // sectionQuick (9–56) + fewMultiWide (3–8): relaxed token/glossary path in passesMultiArchiveRelevance —
    // strict MUST_MATCH rejected most rows when museum metadata omitted query phrases (user: ~45s, pool < 30).
    // Commons-only single archive: same issue — titles rarely contain curator MUST_MATCH tokens.
    var p1SkipRel = (!singleArchive && bulkRecallMode) || (ultraFocus && N > 1) || (N > 1 && !sectionQuick && !fewThemes)
      || (!singleArchive && ultraFocus && N === 1)
      || (!singleArchive && (sectionQuick || fewMultiWide))
      || isCommonsBackedOnlyArchive(singleArchive, ctx.sourcesToQuery);
    if (ctx.continuation) {
      p1SkipRel = (!singleArchive && bulkRecallMode) || (N > 1 && !sectionQuick && !fewThemes)
        || isCommonsBackedOnlyArchive(singleArchive, ctx.sourcesToQuery);
    }
    if (!singleArchive && N > 1) {
      var keysP1Order = keys.slice();
      shuffle(keysP1Order);
      for (var tpr = 0; tpr < P1_TERMS_PER_ROUND; tpr++) {
        var termByKey = {};
        keys.forEach(function(k) { termByKey[k] = sampler.bulkTermPick(k, p1, tpr); });
        var byKey = {};
        var maxLen = 0;
        keys.forEach(function(k) {
          var srcs = sourcesForTheme(k);
          byKey[k] = srcs;
          if (srcs.length > maxLen) maxLen = srcs.length;
        });
        for (var si = 0; si < maxLen; si++) {
          keysP1Order.forEach(function(k) {
            var fn = byKey[k][si];
            if (fn) {
              var t = makeTask(fn, k, termByKey[k], P1_PASS_CAP, p1SkipRel, fetchN_P1);
              t._src = fn.name;
              p1tasks.push(t);
            }
          });
        }
      }
    } else {
      var keysP1Single = keys.slice();
      shuffle(keysP1Single);
      // Term index outer, theme inner: first concurrent wave hits one term per theme (max variety) instead of
      // both terms for theme A before theme B — important when a single archive fans out across many themes.
      for (var tpr2 = 0; tpr2 < P1_TERMS_PER_ROUND; tpr2++) {
        keysP1Single.forEach(function(k) {
          var term = sampler.bulkTermPick(k, p1, tpr2);
          sourcesForTheme(k).forEach(function(fn) {
            var t = makeTask(fn, k, term, P1_PASS_CAP, p1SkipRel, fetchN_P1);
            t._src = fn.name;
            p1tasks.push(t);
          });
        });
      }
    }
    // Order tasks for the concurrent pool: shuffle for random (theme × term × archive) variety, then
    // round-robin by fetcher speed so each **source** gets an early slot — avoids one fast API filling
    // the whole concurrency window before slow archives start (bulk + section + few-multi).
    if (!singleArchive && p1tasks.length > 1) {
      shuffle(p1tasks);
      p1tasks = roundRobinTasksByFetcherSpeed(p1tasks);
    }
    var chunkSz = chunkSzMicroMulti
      || ((!singleArchive && ultraFocus) ? 36
      : (microFocus || (fewThemes && N <= 4)) ? 10
      : sectionQuick ? 96
      : (singleArchive && N <= 64 ? 40 : (multiWideChunk ? 40 : 18)));
    var _sp1 = peekAssemblyState();
    var _shortP1 = !_sp1.sat;
    /** Any multi-archive P1 (incl. bulk catalog): **do not** chunk — one global `withConcurrency` queue keeps
     * every source + theme fed in parallel; chunked `await` waited for stragglers and serialized the run. */
    var p1WideStream = !singleArchive && (N > 1 || (ultraFocus && N === 1));
    if (p1tasks.length && p1WideStream) {
      if (allowMoreApiWork() || (_shortP1 && Date.now() < wallBudget.allowWorkAbsoluteEnd)) {
        await withConcurrency(p1tasks, CONCURRENCY, shouldAbortTasks);
        if (emitPartialMaybeShortcutSearch()) return true;
      }
    } else if (p1tasks.length > chunkSz) {
      if (await runTasksChunked(p1tasks, CONCURRENCY, chunkSz)) return true;
    } else if (p1tasks.length) {
      if (allowMoreApiWork() || (_shortP1 && Date.now() < wallBudget.allowWorkAbsoluteEnd)) {
        await withConcurrency(p1tasks, CONCURRENCY, shouldAbortTasks);
        if (emitPartialMaybeShortcutSearch()) return true;
      }
    }
    if (gridAssemblyFull() && multiArchiveOkToShortCircuit()) return true;
    if (!allowMoreApiWork()) {
      var _sp1b = peekAssemblyState();
      var _shortP1b = !_sp1b.sat;
      if (!_shortP1b || Date.now() >= wallBudget.allowWorkAbsoluteEnd) break;
    }
  }
  return false;
}

module.exports = { runPass1Rounds };
