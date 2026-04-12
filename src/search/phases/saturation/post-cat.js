'use strict';

const { withConcurrency } = require('../../orchestration/concurrency');

const POST_CAT_FINAL_MAX = { bulk: 12, sectionQuick: 4, default: 8 };
const POST_CAT_HUNT_MAX = { bulk: 10, sectionQuick: 3, default: 6 };

/**
 * After Wikimedia category merges: final catch-all dense waves, then last-resort hunt.
 * Runs between `await catResultsPromise` and mandatory straggler waves.
 *
 * @param {object} ctx — closures from doSearch
 * @returns {Promise<undefined|*>} final search result if early exit, else undefined
 */
async function runSaturationPostCatPhases(ctx) {
  var singleArchive = ctx.singleArchive;
  var bulkRecallMode = ctx.bulkRecallMode;
  var sectionQuick = !!ctx.sectionQuick;
  var wideMultiTight = !!ctx.wideMultiTightOrchestration;
  var satTight = sectionQuick || wideMultiTight;
  var keys = ctx.keys;
  var count = ctx.count;
  var wallBudget = ctx.wallBudget;
  var pool = ctx.pool;
  var fetchN = ctx.fetchN;
  var LR_CAP = ctx.LR_CAP;
  var CONCURRENCY = ctx.CONCURRENCY;
  var assembleResults = ctx.assembleResults;
  var resultsSatisfied = ctx.resultsSatisfied;
  var bulkPastSaturationWall = ctx.bulkPastSaturationWall;
  var ensureBulkSaturationClock = ctx.ensureBulkSaturationClock;
  var setRelaxMultiFill = ctx.setRelaxMultiFill;
  var setDesperateMode = ctx.setDesperateMode;
  var syncBulkDesperateRelax = ctx.syncBulkDesperateRelax;
  var sampler = ctx.sampler;
  var sourcesToQuery = ctx.sourcesToQuery;
  var shuffle = ctx.shuffle;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var sourcesForTheme = ctx.sourcesForTheme;
  var sourcesForThemeZeroBucketFirst = ctx.sourcesForThemeZeroBucketFirst;
  var makeTask = ctx.makeTask;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;
  var doneResult = ctx.doneResult;
  var runTasksChunked = ctx.runTasksChunked;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var allowMoreApiWork = typeof ctx.allowMoreApiWork === 'function' ? ctx.allowMoreApiWork : function() { return true; };

  // Final catch-all (every profile): phased P1/P2/LR/fill can still exit with fewer than `count` unique URLs
  // in buckets (filters, caps, fuse timing). Run dense skip-relevance waves until satisfied or limits hit.
  // IMPORTANT: Never trust cached peekAssemblyState() for "are we done?" — stale cache can exit early at 4/48.
  var _assembledNow = assembleResults(count);
  var _needFinalCatchall = !resultsSatisfied(_assembledNow);
  var _postFinalMax = bulkRecallMode
    ? POST_CAT_FINAL_MAX.bulk
    : (satTight ? POST_CAT_FINAL_MAX.sectionQuick : POST_CAT_FINAL_MAX.default);
  if (_needFinalCatchall && Date.now() < wallBudget.allowWorkAbsoluteEnd && !bulkPastSaturationWall()) {
    wallBudget.lateSaturationPhase = true;
    setRelaxMultiFill(true);
    setDesperateMode(true);
    syncBulkDesperateRelax();
    try {
      ensureBulkSaturationClock();
      for (var fgx = 0; fgx < _postFinalMax && Date.now() < Math.min(wallBudget.allowWorkAbsoluteEnd, wallBudget.uxHardEnd) && !bulkPastSaturationWall(); fgx++) {
        pool.markAssemblyCacheDirty();
        var assembledWave = assembleResults(count);
        var waveDone = resultsSatisfied(assembledWave);
        if (waveDone) break;

        wallBudget.stretchCompletionFuseFromNow(
          satTight ? 35000 : bulkRecallMode ? 120000 : 55000,
          satTight ? 45000 : bulkRecallMode ? 150000 : 70000
        );
        pool.clearSourceCaps();
        pool.clearArtistCaps();
        var gapLast = Math.max(0, count - assembledWave.length);
        var fillNLast = Math.min(800, fetchN * 20 + count * 16 + gapLast * 6 + fgx * 8);
        var fillCapLast = Math.max(22000 + fgx * 2000, LR_CAP);
        var termsPerKLast = Math.min(48, Math.max(8, Math.ceil(Math.max(gapLast, count * 0.45) / Math.max(keys.length, 1)) + Math.min(12, Math.floor(fgx / 3))));
        if (bulkRecallMode && gapLast >= 10) {
          termsPerKLast = Math.min(48, termsPerKLast + 6);
        }
        var tasksLast = [];
        var kLast = keys.slice();
        shuffle(kLast);
        reshuffleRotSources();
        if (!singleArchive) {
          for (var tixL = 0; tixL < termsPerKLast; tixL++) {
            var tmLast = {};
            kLast.forEach(function(k) {
              tmLast[k] = sampler.bulkFillTermPick(k, tixL + fgx * 128);
            });
            var _srcOrderLast = fgx >= 1 ? sourcesForThemeZeroBucketFirst : sourcesForTheme;
            for (var siL = 0; siL < sourcesToQuery.length; siL++) {
              kLast.forEach(function(k) {
                var fnL = _srcOrderLast(k)[siL];
                if (!fnL) return;
                tasksLast.push(makeTask(fnL, k, tmLast[k], fillCapLast, true, fillNLast));
              });
            }
          }
        } else {
          kLast.forEach(function(k) {
            for (var tix = 0; tix < termsPerKLast; tix++) {
              var tm = sampler.bulkFillTermPick(k, tix + fgx * 128);
              sourcesToQuery.forEach(function(fn_) {
                tasksLast.push(makeTask(fn_, k, tm, fillCapLast, true, fillNLast));
              });
            }
          });
        }
        if (singleArchive) shuffle(tasksLast);
        if (tasksLast.length) {
          var chLast = 40;
          var coLast = Math.min(CONCURRENCY, 48);
          if (tasksLast.length > chLast) {
            if (await runTasksChunked(tasksLast, coLast, chLast)) return doneResult();
          } else {
            await withConcurrency(tasksLast, coLast, shouldAbortTasks);
          }
        }
        if (emitPartialMaybeShortcutSearch()) return doneResult();
      }
    } finally {
      setDesperateMode(false);
      syncBulkDesperateRelax();
      setRelaxMultiFill(false);
      wallBudget.lateSaturationPhase = false;
    }
  }

  // Last resort: if still short after final catch-all, keep sweeping every source × theme until wall or full.
  pool.markAssemblyCacheDirty();
  var assembledPost = assembleResults(count);
  var _postHuntMax = bulkRecallMode
    ? POST_CAT_HUNT_MAX.bulk
    : (satTight ? POST_CAT_HUNT_MAX.sectionQuick : POST_CAT_HUNT_MAX.default);
  if (Date.now() < wallBudget.allowWorkAbsoluteEnd && !resultsSatisfied(assembledPost) && !bulkPastSaturationWall()) {
    wallBudget.lateSaturationPhase = true;
    setRelaxMultiFill(true);
    setDesperateMode(true);
    syncBulkDesperateRelax();
    try {
      ensureBulkSaturationClock();
      for (var hx = 0; hx < _postHuntMax && Date.now() < Math.min(wallBudget.allowWorkAbsoluteEnd, wallBudget.uxHardEnd) && !bulkPastSaturationWall(); hx++) {
        pool.markAssemblyCacheDirty();
        var aH = assembleResults(count);
        if (resultsSatisfied(aH)) break;

        wallBudget.stretchCompletionFuseFromNow(
          satTight ? 30000 : bulkRecallMode ? 120000 : 60000,
          satTight ? 40000 : bulkRecallMode ? 150000 : 75000
        );
        pool.clearSourceCaps();
        pool.clearArtistCaps();
        var gapH = Math.max(0, count - aH.length);
        var fillNH = Math.min(960, fetchN * 28 + count * 22 + gapH * 8 + hx * 12);
        var fillCapH = Math.max(32000 + hx * 3000, LR_CAP);
        var termsHK = Math.min(56, Math.max(10, Math.ceil(Math.max(gapH, count * 0.5) / Math.max(keys.length, 1)) + Math.min(16, Math.floor(hx / 2))));
        if (bulkRecallMode && gapH >= 10) {
          termsHK = Math.min(56, termsHK + 6);
        }
        var huntTasks = [];
        var kH = keys.slice();
        shuffle(kH);
        reshuffleRotSources();
        if (!singleArchive) {
          for (var hi = 0; hi < termsHK; hi++) {
            var tmH = {};
            kH.forEach(function(k) {
              tmH[k] = sampler.bulkFillTermPick(k, hi + hx * 256);
            });
            var _srcOrderHunt = hx >= 1 ? sourcesForThemeZeroBucketFirst : sourcesForTheme;
            for (var siH = 0; siH < sourcesToQuery.length; siH++) {
              kH.forEach(function(k) {
                var fnH = _srcOrderHunt(k)[siH];
                if (!fnH) return;
                huntTasks.push(makeTask(fnH, k, tmH[k], fillCapH, true, fillNH));
              });
            }
          }
        } else {
          kH.forEach(function(k) {
            for (var hi = 0; hi < termsHK; hi++) {
              var tmh = sampler.bulkFillTermPick(k, hi + hx * 256);
              sourcesToQuery.forEach(function(fn_) {
                huntTasks.push(makeTask(fn_, k, tmh, fillCapH, true, fillNH));
              });
            }
          });
        }
        if (singleArchive) shuffle(huntTasks);
        if (huntTasks.length) {
          var chH = 48;
          var coH = Math.min(CONCURRENCY, 56);
          if (huntTasks.length > chH) {
            if (await runTasksChunked(huntTasks, coH, chH)) return doneResult();
          } else {
            await withConcurrency(huntTasks, coH, shouldAbortTasks);
          }
        }
        if (emitPartialMaybeShortcutSearch()) return doneResult();
      }
    } finally {
      setDesperateMode(false);
      syncBulkDesperateRelax();
      setRelaxMultiFill(false);
      wallBudget.lateSaturationPhase = false;
    }
  }
}

module.exports = { runSaturationPostCatPhases };
