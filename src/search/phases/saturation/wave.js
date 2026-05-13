'use strict';

const { withConcurrency } = require('../../orchestration/concurrency');

/**
 * Mandatory endgame: while still short of `count`, sweep every selected archive × several themes.
 * Uses pool caps via orchestration only — never `clearSubjectCaps` (not on BucketPool).
 *
 * @param {object} ctx — closures from doSearch
 */
async function runMandatoryStragglerWaves(ctx) {
  var singleArchive = ctx.singleArchive;
  var bulkRecallMode = ctx.bulkRecallMode;
  var keys = ctx.keys;
  var count = ctx.count;
  var wallBudget = ctx.wallBudget;
  var pool = ctx.pool;
  var searchT0 = ctx.searchT0;
  var sourcesToQuery = ctx.sourcesToQuery;
  var fetcherAttempted = ctx.fetcherAttempted;
  var fetcherHasAnyBucket = ctx.fetcherHasAnyBucket;
  var assembleResults = ctx.assembleResults;
  var resultsSatisfied = ctx.resultsSatisfied;
  var distinctRecordSourcesInAssembly = ctx.distinctRecordSourcesInAssembly;
  var minDistinctSourcesForGrid = ctx.minDistinctSourcesForGrid;
  var bulkPastSaturationWall = ctx.bulkPastSaturationWall;
  var ensureBulkSaturationClock = ctx.ensureBulkSaturationClock;
  var LR_CAP = ctx.LR_CAP;
  var fetchN = ctx.fetchN;
  var CONCURRENCY = ctx.CONCURRENCY;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var makeTask = ctx.makeTask;
  var sampler = ctx.sampler;
  var riskPolicy = ctx.riskPolicy || {};
  var emitPartialIfBetter = ctx.emitPartialIfBetter;
  var setRelaxMultiFill = ctx.setRelaxMultiFill;
  var setMandatoryStragglerStats = ctx.setMandatoryStragglerStats;
  var setEndgameExitReason = typeof ctx.setEndgameExitReason === 'function' ? ctx.setEndgameExitReason : function(){};
  var allowMoreApiWork = typeof ctx.allowMoreApiWork === 'function' ? ctx.allowMoreApiWork : function() { return true; };

  pool.markAssemblyCacheDirty();
  var _axEntry = assembleResults(count);
  if (singleArchive || bulkPastSaturationWall()) {
    return 0;
  }
  // Do not bail when len>=count but diversity/relevance is still unsatisfied — otherwise we never sweep
  // extra archives (user: diversityShort with 48 cells, V&A-heavy assembly).
  if (_axEntry.length >= count && resultsSatisfied(_axEntry)) {
    return 0;
  }

  wallBudget.lateSaturationPhase = true;
  setRelaxMultiFill(true);
  try {
    ensureBulkSaturationClock();
    var _strWave = 0;
    var _themeCursor = 0;
    var _strMaxWaves = bulkRecallMode && keys.length >= 20 && count >= 48
      ? 16
      : bulkRecallMode
        ? 24
        : 14;
    setMandatoryStragglerStats(0, _strMaxWaves);
    while (
      _strWave < _strMaxWaves &&
      Date.now() < wallBudget.allowWorkAbsoluteEnd &&
      !bulkPastSaturationWall()
    ) {
      var _axLoop = assembleResults(count);
      if (_axLoop.length >= count && resultsSatisfied(_axLoop)) break;
      _strWave++;
      pool.markAssemblyCacheDirty();
      var elapsed = searchT0 ? (Date.now() - searchT0) : 0;
      var _missOnly = sourcesToQuery.filter(function(f) { return f && f.name && !fetcherAttempted[f.name]; });
      var _zeroBucket = sourcesToQuery.filter(function(f) { return f && !fetcherHasAnyBucket(f); });
      var _sweep = _missOnly.length ? _missOnly : (_zeroBucket.length ? _zeroBucket : sourcesToQuery.slice());
      // If a source has never contributed after a long run, stop spending endgame slots on it (unless it was never attempted).
      if (!_missOnly.length && elapsed > 90000) {
        var _proven = _sweep.filter(function(f) { return fetcherHasAnyBucket(f); });
        if (_proven.length) _sweep = _proven;
      }
      console.log('[doSearch] mandatoryStraggler wave='+_strWave+' sweep='+_sweep.map(function(f){ return f.name; }).join(',')+' missOnly='+(_missOnly.length>0?'1':'0'));
      var _capS = elapsed > 50000 && !bulkRecallMode
        ? Math.min(9000, Math.max(5000, LR_CAP))
        : Math.max(36000, LR_CAP, 24000);
      var _rowS = Math.min(480, Math.max(fetchN * 6, count * 4));
      var _tasksS = [];
      var _strThemeCap = bulkRecallMode ? Math.min(keys.length, 18) : Math.min(keys.length, 6);
      if (!bulkRecallMode && elapsed > 45000) {
        _strThemeCap = Math.min(keys.length, Math.max(_strThemeCap, 12));
      }
      if (riskPolicy.stragglerThemeCap) {
        _strThemeCap = Math.min(_strThemeCap, riskPolicy.stragglerThemeCap);
      } else if (bulkRecallMode && keys.length >= 20 && count >= 48) {
        _strThemeCap = keys.length;
      } else if (bulkRecallMode && keys.length >= 20) {
        _strThemeCap = Math.min(keys.length, 24);
      }
      var _themeSpan = Math.min(keys.length, Math.max(1, _strThemeCap));
      var _themeBatch = [];
      for (var _tb = 0; _tb < _themeSpan; _tb++) {
        _themeBatch.push(keys[(_themeCursor + _tb) % keys.length]);
      }
      _themeCursor = (_themeCursor + _themeSpan) % Math.max(keys.length, 1);
      // Interleave tasks by theme×source (avoid slow-source hostage batches).
      for (var _ti = 0; _ti < _themeBatch.length; _ti++) {
        var _k = _themeBatch[_ti];
        var _useBroad = !!(!bulkRecallMode && elapsed > 45000 && sampler && typeof sampler.broadFallbackTerm === 'function');
        var _term = _useBroad ? sampler.broadFallbackTerm(_k)
          : sampler.bulkFillTermPick(_k, _strWave * 41 + _ti);
        for (var _si = 0; _si < _sweep.length; _si++) {
          var fnS = _sweep[_si];
          _tasksS.push(makeTask(fnS, _k, _term, _capS, true, _rowS));
        }
      }
      if (_tasksS.length) {
        await withConcurrency(_tasksS, Math.min(44, CONCURRENCY + 20), shouldAbortTasks);
      }
      emitPartialIfBetter();
      pool.markAssemblyCacheDirty();
      var _finStr = assembleResults(count);
      if (_finStr.length >= count && resultsSatisfied(_finStr)) break;
      if (
        bulkRecallMode &&
        riskPolicy.closeEnoughRatio < 1 &&
        _finStr.length >= Math.ceil(count * riskPolicy.closeEnoughRatio)
      ) {
        setEndgameExitReason('closeEnough');
        break;
      }
    }
    setMandatoryStragglerStats(_strWave, _strMaxWaves);
    return _strWave;
  } finally {
    wallBudget.lateSaturationPhase = false;
    setRelaxMultiFill(false);
  }
}

module.exports = {
  runMandatoryStragglerWaves,
};
