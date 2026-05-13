'use strict';

const { THEMES } = require('../../config/themes');
const { withConcurrency } = require('../orchestration/concurrency');
const { isCommonsBackedOnlyArchive } = require('../orchestration/commons-only-archive');

/**
 * LR_ROUNDS_USE escalating last-resort rounds (pool target maxTotal).
 * Mutates `ctx.stopEarly` and `ctx.skipP2AndLR` when clearing cat-merge gates.
 * @returns {Promise<boolean>} true → caller should `return doneResult()`
 */
async function runLastResortRounds(ctx) {
  var LR_ROUNDS_USE = ctx.LR_ROUNDS_USE;
  var maxTotal = ctx.maxTotal;
  var totalBuckets = ctx.totalBuckets;
  var singleArchive = ctx.singleArchive;
  var pool = ctx.pool;
  var assembleResults = ctx.assembleResults;
  var count = ctx.count;
  var resultsSatisfied = ctx.resultsSatisfied;
  var gridAssemblyFull = ctx.gridAssemblyFull;
  var multiArchiveOkToShortCircuit = ctx.multiArchiveOkToShortCircuit;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;
  var fetchN = ctx.fetchN;
  var bulkRecallMode = ctx.bulkRecallMode;
  var microFocus = ctx.microFocus;
  var ultraFocus = ctx.ultraFocus;
  var fewThemes = ctx.fewThemes;
  var sectionQuick = ctx.sectionQuick;
  var fewMultiWide = ctx.fewMultiWide;
  var N = ctx.N;
  var lrThemeSkipAt = ctx.lrThemeSkipAt;
  var needPerTheme = ctx.needPerTheme;
  var themeCount = ctx.themeCount;
  var keys = ctx.keys;
  var shuffle = ctx.shuffle;
  var sourcesForTheme = ctx.sourcesForTheme;
  var sourcesToQuery = ctx.sourcesToQuery;
  var sampler = ctx.sampler;
  var makeTask = ctx.makeTask;
  var P1_CAP = ctx.P1_CAP;
  var LR_CAP = ctx.LR_CAP;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var multiWideChunk = ctx.multiWideChunk;
  var chunkSzMicroMulti = ctx.chunkSzMicroMulti;
  var runTasksChunked = ctx.runTasksChunked;
  var CONCURRENCY = ctx.CONCURRENCY;
  var peekAssemblyState = ctx.peekAssemblyState;
  var allowMoreApiWork = ctx.allowMoreApiWork;
  var wallBudget = ctx.wallBudget;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var assembledShortOfCount = ctx.assembledShortOfCount;

  for (var lr = 0; lr < LR_ROUNDS_USE; lr++) {
    if (singleArchive) {
      if (totalBuckets() >= maxTotal) break;
    } else {
      if (!assembledShortOfCount || !assembledShortOfCount()) break;
    }
    if (!singleArchive) {
      pool.markAssemblyCacheDirty();
      var _lrAsmGate = assembleResults(count);
      if (_lrAsmGate.length >= count && resultsSatisfied(_lrAsmGate)) break;
      ctx.skipP2AndLR = false;
      ctx.stopEarly = false;
    } else {
      if (ctx.stopEarly || ctx.skipP2AndLR) break;
    }
    if (gridAssemblyFull() && multiArchiveOkToShortCircuit()) break;
    if (emitPartialMaybeShortcutSearch()) return true;
    pool.clearSourceCaps();
    if (lr >= 1) {
    }
    // sectionQuick + fewMultiWide: same relaxed paths as P1/P2 — strict LR starved pools on 3–8 theme picks.
    var skipRel = (!singleArchive && (sectionQuick || fewMultiWide))
      || (!singleArchive && !sectionQuick && !fewThemes && N > 1) || (ultraFocus && N > 1)
      || (microFocus && !ultraFocus && lr >= 1) || (lr >= 2) || (N > 16 && !sectionQuick)
      || isCommonsBackedOnlyArchive(singleArchive, sourcesToQuery);
    var lrMult = (fewThemes || sectionQuick) ? (lr === 0 ? 4 : lr === 1 ? 6 : 8) : lr === 0 ? 2 : lr === 1 ? 3 : 5;
    var lrN = Math.min(480, fetchN * lrMult);
    if (bulkRecallMode && !singleArchive) lrN = Math.min(lrN, 72 + count);
    else if (!singleArchive && microFocus) lrN = Math.min(lrN, 80 + count);
    var lrCap = lr === 0 ? P1_CAP : LR_CAP;

    var lrTasks = [];
    pool.markAssemblyCacheDirty();
    var _lrAsmQuick = assembleResults(count).length;
    var _lrGridShort = !singleArchive && !peekAssemblyState().sat;
    var _poolCriticallyThin = !singleArchive && _lrAsmQuick < Math.max(8, Math.floor(count * 0.18));
    if (!singleArchive && keys.length > 1) {
      var lrKeysActive = keys.filter(function(k) {
        if (_lrGridShort || _poolCriticallyThin) return true;
        if (N > 1 && themeCount(k) >= lrThemeSkipAt && lr < 2) return false;
        return true;
      });
      var lrPackByK = {};
      var maxTermsLr = 0;
      lrKeysActive.forEach(function(k) {
        var doSkip = skipRel || (lr >= 1 && themeCount(k) < Math.ceil(needPerTheme / 2));
        var termsLr = ultraFocus
          ? [sampler.bulkTermPick(k, lr, 0), sampler.bulkTermPick(k, lr, 1), sampler.bulkTermPick(k, lr, 2), sampler.bulkTermPick(k, lr, 3)]
          : microFocus ? [sampler.bulkTermPick(k, lr, 0), sampler.bulkTermPick(k, lr, 1)]
          : (!singleArchive && bulkRecallMode && count >= 48
            ? sampler.lrTermsForBulkKey(k, lr)
            : (!singleArchive && count >= 48
              ? (sectionQuick && lr < 2
                ? [sampler.bulkTermPick(k, lr, 0)]
                : [sampler.bulkTermPick(k, lr, 0), sampler.bulkTermPick(k, lr, 1)])
              : [sampler.bulkTermPick(k, lr, 0)]));
        lrPackByK[k] = { terms: termsLr, doSkip: doSkip };
        if (termsLr.length > maxTermsLr) maxTermsLr = termsLr.length;
      });
      reshuffleRotSources();
      var maxLenLr = sourcesToQuery.length;
      var lrKeysOrder = lrKeysActive.slice();
      if (sectionQuick || fewThemes) shuffle(lrKeysOrder);
      for (var tix = 0; tix < maxTermsLr; tix++) {
        for (var siLr = 0; siLr < maxLenLr; siLr++) {
          lrKeysOrder.forEach(function(k) {
            var pack = lrPackByK[k];
            if (!pack || tix >= pack.terms.length) return;
            var fnLr = sourcesForTheme(k)[siLr];
            if (!fnLr) return;
            var term = pack.terms[tix];
            var doSkip = pack.doSkip;
            console.log('[LR'+(lr+1)+(doSkip?'/norel':'')+']', THEMES[k]?THEMES[k].label:k, '—', term);
            lrTasks.push(makeTask(fnLr, k, term, lrCap, doSkip, lrN));
          });
        }
      }
    } else {
      keys.forEach(function(k) {
        if (!_lrGridShort && !_poolCriticallyThin && N > 1 && themeCount(k) >= lrThemeSkipAt && lr < 2) return;
        var doSkip = skipRel || (lr >= 1 && themeCount(k) < Math.ceil(needPerTheme / 2));
        var termsLr = ultraFocus
          ? [sampler.bulkTermPick(k, lr, 0), sampler.bulkTermPick(k, lr, 1), sampler.bulkTermPick(k, lr, 2), sampler.bulkTermPick(k, lr, 3)]
          : microFocus ? [sampler.bulkTermPick(k, lr, 0), sampler.bulkTermPick(k, lr, 1)]
          : (!singleArchive && bulkRecallMode && count >= 48
            ? sampler.lrTermsForBulkKey(k, lr)
            : (!singleArchive && count >= 48
              ? (sectionQuick && lr < 2
                ? [sampler.bulkTermPick(k, lr, 0)]
                : [sampler.bulkTermPick(k, lr, 0), sampler.bulkTermPick(k, lr, 1)])
              : [sampler.bulkTermPick(k, lr, 0)]));
        termsLr.forEach(function(term) {
          console.log('[LR'+(lr+1)+(doSkip?'/norel':'')+']', THEMES[k]?THEMES[k].label:k, '—', term);
          var lrSrc = sourcesToQuery.slice();
          shuffle(lrSrc);
          lrSrc.forEach(function(fn) {
            lrTasks.push(makeTask(fn, k, term, lrCap, doSkip, lrN));
          });
        });
      });
    }
    if (lrTasks.length) {
      if (!singleArchive && !(bulkRecallMode && N > 1)) shuffle(lrTasks);
      var lrChunkSz = multiWideChunk ? 44
        : ((!singleArchive && ultraFocus) ? 44
        : (chunkSzMicroMulti || 18));
      var _slr = peekAssemblyState();
      var _shortLr = !_slr.sat;
      var lrWideStream = !singleArchive && (sectionQuick || fewMultiWide);
      if (lrWideStream) {
        if (allowMoreApiWork() || (_shortLr && Date.now() < Math.min(wallBudget.allowWorkAbsoluteEnd, wallBudget.uxHardEnd))) {
          await withConcurrency(lrTasks, CONCURRENCY, shouldAbortTasks);
        }
      } else if (lrTasks.length > lrChunkSz) {
        if (await runTasksChunked(lrTasks, CONCURRENCY, lrChunkSz)) return true;
      } else {
        if (allowMoreApiWork() || (_shortLr && Date.now() < Math.min(wallBudget.allowWorkAbsoluteEnd, wallBudget.uxHardEnd))) {
          await withConcurrency(lrTasks, CONCURRENCY, shouldAbortTasks);
        }
      }
    }
    if (emitPartialMaybeShortcutSearch()) return true;
    if (gridAssemblyFull() && multiArchiveOkToShortCircuit()) return true;
  }
  return false;
}

module.exports = { runLastResortRounds };
