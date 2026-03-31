'use strict';

const { expandedTermsForTheme } = require('../../config/theme-term-pool');
const { withConcurrency } = require('../orchestration/concurrency');

/**
 * Curated term-file slices per (source × theme).
 * @param {object} ctx — closures from doSearch
 * @param {string} sweepTag — preP1, postP2, postLR, postLRdeep, etc.
 * @returns {Promise<boolean>} true → caller should return doneResult()
 */
async function runBulkVocabFileSweep(ctx, sweepTag) {
  var bulkRecallMode = ctx.bulkRecallMode;
  var singleArchive = ctx.singleArchive;
  var stopEarly = ctx.stopEarly;
  var N = ctx.N;
  var gridAssemblyFull = ctx.gridAssemblyFull;
  var wallBudget = ctx.wallBudget;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var sourcesForTheme = ctx.sourcesForTheme;
  var keys = ctx.keys;
  var sourcesToQuery = ctx.sourcesToQuery;
  var makeTask = ctx.makeTask;
  var P1_PASS_CAP = ctx.P1_PASS_CAP;
  var fetchN_P1 = ctx.fetchN_P1;
  var CONCURRENCY = ctx.CONCURRENCY;
  var runTasksChunked = ctx.runTasksChunked;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var allowMoreApiWork = ctx.allowMoreApiWork;
  var peekAssemblyState = ctx.peekAssemblyState;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;

  if (!bulkRecallMode || singleArchive || stopEarly) return false;
  if (gridAssemblyFull()) return false;
  if (Date.now() >= wallBudget.allowWorkAbsoluteEnd) return false;
  // Thousands of (source × theme × stripe × 12) tasks — skip for large sections except last-chance deep stripe.
  if (N > 14 && sweepTag !== 'postLRdeep') return false;
  var stripes = sweepTag === 'postP2' ? [0, 20, 42]
    : sweepTag === 'postLR' ? [10, 32, 54]
    : sweepTag === 'postLRdeep' ? [64, 86, 108]
    : sweepTag === 'preP1' ? [0, 18, 36]
    : [24, 46, 68];
  var TERMS_STRIPE = 12;
  reshuffleRotSources();
  var vTasks = [];
  var kOrdV = keys.slice();
  var maxLenV = sourcesToQuery.length;
  for (var siV = 0; siV < maxLenV; siV++) {
    kOrdV.forEach(function(kk) {
      var fnV = sourcesForTheme(kk)[siV];
      if (!fnV) return;
      var list = expandedTermsForTheme(kk);
      for (var sti = 0; sti < stripes.length; sti++) {
        var baseOff = stripes[sti];
        for (var wi = 0; wi < TERMS_STRIPE; wi++) {
          var ix = baseOff + wi;
          if (ix >= list.length) break;
          var t = list[ix];
          if (t && String(t).trim()) vTasks.push(makeTask(fnV, kk, String(t).trim(), P1_PASS_CAP, true, fetchN_P1, true));
        }
      }
    });
  }
  if (!vTasks.length) return false;
  var vConc = Math.min(14, Math.max(10, CONCURRENCY));
  var vChunk = 48;
  console.log('[doSearch] vocabFile '+sweepTag+' tasks='+vTasks.length+' stripes='+stripes.join(',')+' x'+TERMS_STRIPE);
  if (vTasks.length > vChunk) {
    if (await runTasksChunked(vTasks, vConc, vChunk)) return true;
  } else {
    if (allowMoreApiWork() || !peekAssemblyState().sat) {
      await withConcurrency(vTasks, vConc, shouldAbortTasks);
      if (emitPartialMaybeShortcutSearch()) return true;
    }
  }
  return false;
}

module.exports = { runBulkVocabFileSweep };
