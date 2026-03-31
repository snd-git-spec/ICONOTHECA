'use strict';

const { withConcurrency } = require('../orchestration/concurrency');

/**
 * Lattice waves before P1 (bulk systematic interleaving).
 * @returns {Promise<boolean>} true → caller should `return doneResult()`
 */
async function runLatticeWaves(ctx) {
  var LATTICE_WAVES = ctx.LATTICE_WAVES;
  if (LATTICE_WAVES <= 0) return false;

  var wallBudget = ctx.wallBudget;
  var gridAssemblyFull = ctx.gridAssemblyFull;
  var multiArchiveOkToShortCircuit = ctx.multiArchiveOkToShortCircuit;
  var pool = ctx.pool;
  var assembleResults = ctx.assembleResults;
  var count = ctx.count;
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
  var ultraFocus = ctx.ultraFocus;
  var fewThemes = ctx.fewThemes;
  var sectionQuick = ctx.sectionQuick;
  var bulkRecallMode = ctx.bulkRecallMode;
  var N = ctx.N;
  var microFocus = ctx.microFocus;
  var multiWideChunk = ctx.multiWideChunk;
  var runTasksChunked = ctx.runTasksChunked;
  var CONCURRENCY = ctx.CONCURRENCY;
  var peekAssemblyState = ctx.peekAssemblyState;
  var allowMoreApiWork = ctx.allowMoreApiWork;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;

  for (var lw = 0; lw < LATTICE_WAVES && !ctx.stopEarly && Date.now() < wallBudget.allowWorkAbsoluteEnd; lw++) {
    if (gridAssemblyFull() && multiArchiveOkToShortCircuit()) break;
    pool.markAssemblyCacheDirty();
    var _asLattice = assembleResults(count).length;
    reshuffleRotSources();
    var latticeTasks = [];
    var latticeSkipRel = !singleArchive || ultraFocus;
    for (var tprL = 0; tprL < P1_TERMS_PER_ROUND; tprL++) {
      var termByKeyL = {};
      var keysLatticeOrder = keys.slice();
      shuffle(keysLatticeOrder);
      keysLatticeOrder.forEach(function(k) { termByKeyL[k] = sampler.nextBulkSystematicTerm(k); });
      var byKeyL = {};
      var maxLenL = 0;
      keysLatticeOrder.forEach(function(k) {
        var srcsL = sourcesForTheme(k);
        byKeyL[k] = srcsL;
        if (srcsL.length > maxLenL) maxLenL = srcsL.length;
      });
      for (var siL = 0; siL < maxLenL; siL++) {
        keysLatticeOrder.forEach(function(k) {
          var fnL = byKeyL[k][siL];
          if (fnL) latticeTasks.push(makeTask(fnL, k, termByKeyL[k], P1_PASS_CAP, latticeSkipRel, fetchN_P1));
        });
      }
    }
    if (!latticeTasks.length) continue;
    // Do not shuffle: order is already theme×source interleaved; shuffle clusters same fetcher → rate limits / [].
    if (!singleArchive && (ultraFocus || !(fewThemes || sectionQuick)) && !bulkRecallMode) shuffle(latticeTasks);
    var chunkSzLattice = (!singleArchive && ultraFocus) ? 36
      : (microFocus || (fewThemes && N <= 4)) ? 10
      : sectionQuick ? 40
      : (singleArchive && N <= 64 ? 40 : (multiWideChunk ? 28 : 18));
    console.log('[doSearch] lattice wave '+(lw+1)+'/'+LATTICE_WAVES+' tasks='+latticeTasks.length+' assembledBefore='+_asLattice);
    if (latticeTasks.length > chunkSzLattice) {
      if (await runTasksChunked(latticeTasks, CONCURRENCY, chunkSzLattice)) return true;
    } else {
      var _slattice = peekAssemblyState();
      var _shortLattice = !_slattice.sat;
      if (allowMoreApiWork() || (_shortLattice && Date.now() < wallBudget.allowWorkAbsoluteEnd)) {
        await withConcurrency(latticeTasks, CONCURRENCY, shouldAbortTasks);
        if (emitPartialMaybeShortcutSearch()) return true;
      }
    }
    if (emitPartialMaybeShortcutSearch()) return true;
  }
  return false;
}

module.exports = { runLatticeWaves };
