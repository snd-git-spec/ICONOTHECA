'use strict';

const { withConcurrency } = require('../orchestration/concurrency');

/**
 * One curated query per (source index × theme) before lattice/vocab/P1.
 * @param {object} ctx — closures from doSearch (bulk/sectionQuick bootstrap)
 * @returns {Promise<boolean>} true → caller should return doneResult()
 */
async function runBulkMandatoryBootstrapPass(ctx) {
  var singleArchive = ctx.singleArchive;
  var stopEarly = ctx.stopEarly;
  var bulkRecallMode = ctx.bulkRecallMode;
  var sectionQuick = ctx.sectionQuick;
  var gridAssemblyFull = ctx.gridAssemblyFull;
  var wallBudget = ctx.wallBudget;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var sourcesForTheme = ctx.sourcesForTheme;
  var sourcesToQuery = ctx.sourcesToQuery;
  var keys = ctx.keys;
  var shuffle = ctx.shuffle;
  var N = ctx.N;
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
  var BOOTSTRAP_EARLY_AVOID = {
    fetchBHL: true,
    fetchWellcome: true,
  };

  if (singleArchive || stopEarly) return false;
  var fewMultiWide = !singleArchive && N >= 3 && N <= 8;
  /** One theme × all archives: seed with systematic terms before P1 — otherwise niche rand picks strand pool=0. */
  var ultraSingleAllArchives = !singleArchive && N === 1;
  if (!bulkRecallMode && !sectionQuick && !fewMultiWide && !ultraSingleAllArchives) return false;
  if (gridAssemblyFull()) return false;
  if (Date.now() >= wallBudget.allowWorkAbsoluteEnd) return false;
  reshuffleRotSources();
  var bootTasks = [];
  var maxLenB = sourcesToQuery.length;
  var bootKeyOrder = keys.slice();
  shuffle(bootKeyOrder);
  // SectionQuick/fewMultiWide were starved by "one hit per archive index" (e.g. 17 themes → only 14 tasks).
  // For wide interactive searches, seed each theme with a couple of fast/proven sources immediately.
  if (sectionQuick || fewMultiWide) {
    var perThemeBootstrap = countBootstrapPerTheme(N);
    for (var kb = 0; kb < bootKeyOrder.length; kb++) {
      var key = bootKeyOrder[kb];
      var srcs = sourcesForTheme(key);
      var taken = 0;
      for (var sb = 0; sb < srcs.length && taken < perThemeBootstrap; sb++) {
        var fnSeed = srcs[sb];
        if (!fnSeed || !fnSeed.name) continue;
        if (BOOTSTRAP_EARLY_AVOID[fnSeed.name]) continue;
        var qSeed = sampler.nextBulkSystematicTerm(key);
        bootTasks.push(makeTask(fnSeed, key, qSeed, P1_PASS_CAP, true, fetchN_P1, true));
        taken++;
      }
    }
    var anchorByName = Object.create(null);
    for (var ax = 0; ax < sourcesToQuery.length; ax++) {
      var sfx = sourcesToQuery[ax];
      if (sfx && sfx.name) anchorByName[sfx.name] = sfx;
    }
    // Flickr + Europeana often return quickly; Wikimedia/Met/DPLA stay as proven anchors.
    var anchorNames = ['fetchWikimedia', 'fetchFlickrCommons', 'fetchEuropeana', 'fetchMet', 'fetchDPLA'];
    for (var al = 0; al < anchorNames.length; al++) {
      var aFn = anchorByName[anchorNames[al]];
      if (!aFn) continue;
      for (var ak = 0; ak < bootKeyOrder.length; ak++) {
        var aKey = bootKeyOrder[ak];
        var qA = sampler.nextBulkSystematicTerm(aKey);
        bootTasks.push(makeTask(aFn, aKey, qA, P1_PASS_CAP, true, fetchN_P1, true));
      }
    }
  } else {
    // Dense N×archives explodes (e.g. 12×24=288) before P1 — use one hit per archive index unless N is tiny.
    var sparseBootstrap = N > 8 || fewMultiWide;
    if (sparseBootstrap) {
      for (var siB = 0; siB < maxLenB; siB++) {
        var kPick = bootKeyOrder[(siB * 7 + maxLenB) % bootKeyOrder.length];
        var fnB = sourcesForTheme(kPick)[siB];
        if (!fnB) continue;
        var q0 = sampler.nextBulkSystematicTerm(kPick);
        bootTasks.push(makeTask(fnB, kPick, q0, P1_PASS_CAP, true, fetchN_P1, true));
      }
    } else {
      for (var siB2 = 0; siB2 < maxLenB; siB2++) {
        bootKeyOrder.forEach(function(k) {
          var fnB2 = sourcesForTheme(k)[siB2];
          if (!fnB2) return;
          var q0b = sampler.nextBulkSystematicTerm(k);
          bootTasks.push(makeTask(fnB2, k, q0b, P1_PASS_CAP, true, fetchN_P1, true));
        });
      }
    }
  }
  if (!bootTasks.length) return false;
  var wideBoot = (bulkRecallMode || sectionQuick || fewMultiWide) && !singleArchive;
  var bConc = wideBoot ? Math.min(52, Math.max(CONCURRENCY, 40)) : Math.min(14, Math.max(10, CONCURRENCY));
  var bChunk = wideBoot ? 80 : 40;
  console.log('[doSearch] mandatoryBootstrap tasks='+bootTasks.length+' themes='+N+' archives='+maxLenB);
  if (bootTasks.length > bChunk) {
    if (await runTasksChunked(bootTasks, bConc, bChunk)) return true;
  } else {
    var countTarget = ctx.count;
    var poolStillShortOfGrid =
      typeof countTarget === 'number' &&
      countTarget > 0 &&
      typeof ctx.totalBuckets === 'function' &&
      ctx.totalBuckets() < countTarget;
    // Never skip mandatory bootstrap while the pool cannot possibly fill the grid — allowMoreApiWork can be false
    // briefly (e.g. fuse edge) even when sat is still false, which used to skip all seed tasks and strand runs at tb=0.
    if (allowMoreApiWork() || !peekAssemblyState().sat || poolStillShortOfGrid) {
      await withConcurrency(bootTasks, bConc, shouldAbortTasks);
      if (emitPartialMaybeShortcutSearch()) return true;
    }
  }
  return false;
}

function countBootstrapPerTheme(N) {
  if (N >= 24) return 2;
  if (N >= 12) return 3;
  return 4;
}

module.exports = { runBulkMandatoryBootstrapPass };
