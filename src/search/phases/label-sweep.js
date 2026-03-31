'use strict';

const { THEME_ANCHORS } = require('../../config/themes');
const { withConcurrency } = require('../orchestration/concurrency');

/**
 * Multi-query coverage per (source × theme): curated systematic term, snake_case key, rotating anchor.
 * @param {object} ctx — closures from doSearch
 * @param {string} sweepTag — diagnostic tag for logs
 * @returns {Promise<boolean>} true → caller should return doneResult()
 */
async function runBulkLabelCoverageSweep(ctx, sweepTag) {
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
  var sampler = ctx.sampler;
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
  reshuffleRotSources();
  var labelTasks = [];
  var kOrdCov = keys.slice();
  // MUST match P1 ordering: source index × themes — NOT "all themes for source A then all for B" (that
  // queued thousands of tasks per museum first; chunks of 28–48 hit one API only → rate limits + empty pools).
  var maxLenCov = sourcesToQuery.length;
  var thinBulkLabel = N > 16;
  for (var siCov = 0; siCov < maxLenCov; siCov++) {
    kOrdCov.forEach(function(kk) {
      var fnCov = sourcesForTheme(kk)[siCov];
      if (!fnCov) return;
      var curated = sampler.nextBulkSystematicTerm(kk);
      labelTasks.push(makeTask(fnCov, kk, curated, P1_PASS_CAP, true, fetchN_P1, true));
      if (thinBulkLabel) return;
      var snake = kk.replace(/_/g, ' ');
      if (snake.length > 2 && snake.toLowerCase() !== String(curated).toLowerCase()) {
        labelTasks.push(makeTask(fnCov, kk, snake, P1_PASS_CAP, true, fetchN_P1, true));
      }
      var anch = THEME_ANCHORS[kk];
      if (anch && anch.length) {
        var aPick = anch[(siCov + kk.length * 7) % anch.length];
        if (aPick && aPick.toLowerCase() !== String(curated).toLowerCase() && aPick.toLowerCase() !== snake.toLowerCase()) {
          labelTasks.push(makeTask(fnCov, kk, aPick, P1_PASS_CAP, true, fetchN_P1, true));
        }
      }
    });
  }
  if (!labelTasks.length) return false;
  var covConc = Math.min(12, Math.max(8, CONCURRENCY));
  var covChunk = 28;
  console.log('[doSearch] labelCoverage '+sweepTag+' tasks='+labelTasks.length+' conc='+covConc);
  if (labelTasks.length > covChunk) {
    if (await runTasksChunked(labelTasks, covConc, covChunk)) return true;
  } else {
    if (allowMoreApiWork() || !peekAssemblyState().sat) {
      await withConcurrency(labelTasks, covConc, shouldAbortTasks);
      if (emitPartialMaybeShortcutSearch()) return true;
    }
  }
  return false;
}

module.exports = { runBulkLabelCoverageSweep };
