'use strict';

const { withConcurrency } = require('../orchestration/concurrency');

/**
 * Lower = faster / lower latency. Used to float quick-responding sources to the front of the
 * p1tasks array so the concurrency pool picks them up first and the user sees initial results
 * sooner. Slow sources still run — they just don't occupy the earliest concurrency slots.
 */
var _P1_SOURCE_SPEED = {
  fetchEuropeana: 1, fetchRijks: 1, fetchDPLA: 1, fetchWellcome: 1,
  fetchChicago: 1, fetchCleveland: 1, fetchNGA: 1, fetchMIA: 1,
  fetchWalters: 1, fetchSMK: 1, fetchRISD: 1, fetchBrooklyn: 1,
  fetchHarvard: 1, fetchPrinceton: 1, fetchNypl: 1, fetchDigitalNZ: 1,
  fetchFinna: 1, fetchOpenverse: 1, fetchInternetArchive: 1,
  fetchWikimedia: 2, fetchWikimediaCategory: 2, fetchFlickrCommons: 2,
  fetchBodleian: 2, fetchNationalGalleryUk: 2, fetchTate: 2,
  fetchYale: 2, fetchGetty: 2, fetchBritishMuseumGetty: 2, fetchHeidelberg: 2,
  fetchVatican: 2, fetchHistorypin: 2, fetchScienceHistory: 2, fetchMfa: 2,
  fetchBHL: 2, fetchMDS: 2,
  fetchPolona: 3, fetchBSB: 3, fetchMet: 3,
  fetchSmithsonian: 4,
};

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
    var p1SkipRel = (!singleArchive && bulkRecallMode) || (ultraFocus && N > 1) || (N > 1 && !sectionQuick && !fewThemes)
      || (!singleArchive && ultraFocus && N === 1)
      || (!singleArchive && (sectionQuick || fewMultiWide));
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
      keysP1Single.forEach(function(k) {
        for (var tpr2 = 0; tpr2 < P1_TERMS_PER_ROUND; tpr2++) {
          var term = sampler.bulkTermPick(k, p1, tpr2);
          sourcesForTheme(k).forEach(function(fn) {
            var t = makeTask(fn, k, term, P1_PASS_CAP, p1SkipRel, fetchN_P1);
            t._src = fn.name;
            p1tasks.push(t);
          });
        }
      });
    }
    if (!singleArchive && !(bulkRecallMode && N > 1) && (ultraFocus || !(fewThemes || sectionQuick) || (fewThemes && N > 1))) shuffle(p1tasks);
    // After any shuffle, float fast-responding sources to the front so early concurrency slots go to
    // sources that return results quickly. Slow sources (Smithsonian, Met, BSB) still run — they
    // just don't block initial result streaming. Stable sort preserves the shuffle-diversity within
    // each speed tier.
    if (!singleArchive && p1tasks.length > 1) {
      p1tasks.sort(function(a, b) {
        return (_P1_SOURCE_SPEED[a._src] || 2) - (_P1_SOURCE_SPEED[b._src] || 2);
      });
    }
    var chunkSz = chunkSzMicroMulti
      || ((!singleArchive && ultraFocus) ? 36
      : (microFocus || (fewThemes && N <= 4)) ? 10
      : sectionQuick ? 96
      : (singleArchive && N <= 64 ? 40 : (multiWideChunk ? 40 : 18)));
    if (p1tasks.length > chunkSz) {
      if (await runTasksChunked(p1tasks, CONCURRENCY, chunkSz)) return true;
    } else {
      var _sp1 = peekAssemblyState();
      var _shortP1 = !_sp1.sat;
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
