'use strict';

const { withConcurrency } = require('../orchestration/concurrency');
const { isCommonsBackedOnlyArchive } = require('../orchestration/commons-only-archive');

/**
 * Optional partial emit + P2 pass for thin themes / breadth.
 * Mutates `ctx.skipP2AndLR` when appropriate.
 * @returns {Promise<boolean>} true → caller should `return doneResult()`
 */
async function runPass2Section(ctx) {
  if (ctx.stopEarly) return false;

  if (ctx.emitPartialMaybeShortcutSearch()) return true;

  var keys = ctx.keys;
  var themeCount = ctx.themeCount;
  var needPerTheme = ctx.needPerTheme;
  var peekAssemblyState = ctx.peekAssemblyState;
  var microFocus = ctx.microFocus;
  var bulkRecallMode = ctx.bulkRecallMode;
  var sectionQuick = ctx.sectionQuick;
  var fewMultiWide = ctx.fewMultiWide;
  var P2_ENABLED = ctx.P2_ENABLED;
  var totalBuckets = ctx.totalBuckets;
  var maxTotal = ctx.maxTotal;
  var wallBudget = ctx.wallBudget;
  var allowMoreApiWork = ctx.allowMoreApiWork;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var sourcesForTheme = ctx.sourcesForTheme;
  var sampler = ctx.sampler;
  var makeTask = ctx.makeTask;
  var shuffle = ctx.shuffle;
  var P1_CAP = ctx.P1_CAP;
  var singleArchive = ctx.singleArchive;
  var ultraFocus = ctx.ultraFocus;
  var N = ctx.N;
  var fewThemes = ctx.fewThemes;
  var count = ctx.count;
  var chunkSzMicroMulti = ctx.chunkSzMicroMulti;
  var multiWideChunk = ctx.multiWideChunk;
  var runTasksChunked = ctx.runTasksChunked;
  var CONCURRENCY = ctx.CONCURRENCY;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;
  var gridAssemblyFull = ctx.gridAssemblyFull;
  var multiArchiveOkToShortCircuit = ctx.multiArchiveOkToShortCircuit;
  var shouldSkipP2LrBecauseGridDone = ctx.shouldSkipP2LrBecauseGridDone;

  var shortKeys = keys.filter(function(k){ return themeCount(k) < needPerTheme; });
  var gridShort = !peekAssemblyState().sat;
  var p2Keys = microFocus ? keys : ((bulkRecallMode || sectionQuick) && gridShort ? keys : shortKeys);
  var _p2snapGate = peekAssemblyState();
  var _p2shortGate = !_p2snapGate.sat;
  if (!ctx.stopEarly && !ctx.skipP2AndLR && P2_ENABLED && p2Keys.length && _p2shortGate && (totalBuckets() < maxTotal || !singleArchive) && (allowMoreApiWork() || Date.now() < wallBudget.allowWorkAbsoluteEnd)) {
    reshuffleRotSources();
    var p2tasks = [];
    var p2SkipRel = (!singleArchive && bulkRecallMode) || (ultraFocus && N > 1) || (!singleArchive && (sectionQuick || fewMultiWide))
      || isCommonsBackedOnlyArchive(singleArchive, ctx.sourcesToQuery);
    if (!singleArchive && p2Keys.length > 1) {
      var maxP2 = 0;
      var p2nByKey = {};
      p2Keys.forEach(function(k) {
        var p2n = ultraFocus ? (singleArchive ? 12 : 7) : microFocus ? 6
          : (fewThemes || sectionQuick)
            ? (sectionQuick && count >= 48 ? 2 : 3)
          : (singleArchive ? (N <= 24 ? 3 : N <= 64 ? 2 : 3) : (count >= 48 ? 3 : 2));
        if (microFocus && !singleArchive) p2n = ultraFocus ? Math.min(p2n, 5) : Math.min(p2n, 2);
        if (bulkRecallMode && !singleArchive && N > 12) p2n = Math.min(p2n, 1);
        p2nByKey[k] = p2n;
        if (p2n > maxP2) maxP2 = p2n;
      });
      var termsByKey = {};
      p2Keys.forEach(function(k) {
        termsByKey[k] = [];
        for (var pi = 0; pi < p2nByKey[k]; pi++) termsByKey[k].push(sampler.bulkTermPick(k, pi, pi));
      });
      for (var pir = 0; pir < maxP2; pir++) {
        var termByKey = {};
        p2Keys.forEach(function(k) {
          var arr = termsByKey[k];
          termByKey[k] = (arr && pir < arr.length) ? arr[pir] : null;
        });
        var byKeySrc = {};
        var maxLenP2 = 0;
        p2Keys.forEach(function(k) {
          var srcs = sourcesForTheme(k);
          byKeySrc[k] = srcs;
          if (srcs.length > maxLenP2) maxLenP2 = srcs.length;
        });
        for (var si2 = 0; si2 < maxLenP2; si2++) {
          p2Keys.forEach(function(k) {
            var fn = byKeySrc[k][si2];
            var tm = termByKey[k];
            if (fn && tm != null) p2tasks.push(makeTask(fn, k, tm, P1_CAP, p2SkipRel));
          });
        }
      }
    } else {
      p2Keys.forEach(function(k) {
        var p2n = ultraFocus ? (singleArchive ? 12 : 7) : microFocus ? 6
          : (fewThemes || sectionQuick)
            ? (sectionQuick && count >= 48 ? 2 : 3)
          : (singleArchive ? (N <= 24 ? 3 : N <= 64 ? 2 : 3) : (count >= 48 ? 3 : 2));
        if (microFocus && !singleArchive) p2n = ultraFocus ? Math.min(p2n, 5) : Math.min(p2n, 2);
        if (bulkRecallMode && !singleArchive && N > 12) p2n = Math.min(p2n, 1);
        var terms = [];
        for (var pi = 0; pi < p2n; pi++) terms.push(sampler.bulkTermPick(k, pi, pi));
        terms.forEach(function(term) {
          sourcesForTheme(k).forEach(function(fn) {
            p2tasks.push(makeTask(fn, k, term, P1_CAP, p2SkipRel));
          });
        });
      });
    }
    if (!singleArchive && !(bulkRecallMode && N > 1)) shuffle(p2tasks);
    var p2ChunkSz = chunkSzMicroMulti
      || ((!singleArchive && ultraFocus) ? 36
      : (microFocus || (fewThemes && N <= 4)) ? 10
      : sectionQuick ? 40
      : (singleArchive && N <= 64 ? 40 : (multiWideChunk ? 40 : 18)));
    var _sp2 = peekAssemblyState();
    var _shortP2 = !_sp2.sat;
    var p2WideStream = !singleArchive && (sectionQuick || fewMultiWide);
    if (p2tasks.length && p2WideStream) {
      if (allowMoreApiWork() || (_shortP2 && Date.now() < wallBudget.allowWorkAbsoluteEnd)) {
        await withConcurrency(p2tasks, CONCURRENCY, shouldAbortTasks);
        if (emitPartialMaybeShortcutSearch()) return true;
      }
    } else if (p2tasks.length > p2ChunkSz) {
      if (await runTasksChunked(p2tasks, CONCURRENCY, p2ChunkSz)) return true;
    } else if (p2tasks.length) {
      if (allowMoreApiWork() || (_shortP2 && Date.now() < wallBudget.allowWorkAbsoluteEnd)) {
        await withConcurrency(p2tasks, CONCURRENCY, shouldAbortTasks);
        if (emitPartialMaybeShortcutSearch()) return true;
      }
    }
    if (emitPartialMaybeShortcutSearch()) return true;
    if (gridAssemblyFull() && multiArchiveOkToShortCircuit()) return true;
    if (ctx.stopEarly || shouldSkipP2LrBecauseGridDone()) ctx.skipP2AndLR = true;
  }

  return false;
}

module.exports = { runPass2Section };
