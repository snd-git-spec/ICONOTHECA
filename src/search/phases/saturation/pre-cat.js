'use strict';

const { withConcurrency } = require('../../orchestration/concurrency');

const SATURATION_LOOP_FAILSAFE = 200000;
/** Multi-archive fill / desperate loops used only `allowWorkAbsoluteEnd` (4h) — could run 10+ minutes at pool 20. */
const MULTI_SAT_FILL_MAX_ROUNDS = { bulk: 22, sectionQuick: 4, default: 12 };
const MULTI_DESPERATE_MAX_WAVES = { bulk: 16, sectionQuick: 3, default: 10 };

/**
 * Saturation waves before Wikimedia category merges resolve: single-archive fill,
 * multi-archive relevance-off top-up, rescue, desperate escalation.
 * Uses `clearSourceCaps` / `clearArtistCaps` only where the original did — not `clearSubjectCaps`.
 *
 * @param {object} ctx — closures from doSearch; may mutate relax/desperate via setters
 * @returns {Promise<undefined|*>} final search result if early exit, else undefined
 */
async function runSaturationPreCatPhases(ctx) {
  var singleArchive = ctx.singleArchive;
  var bulkRecallMode = ctx.bulkRecallMode;
  var sectionQuick = !!ctx.sectionQuick;
  var wideMultiTight = !!ctx.wideMultiTightOrchestration;
  /** sectionQuick or fewMultiWide (3–8 themes) — same saturation discipline as section rows. */
  var satTight = sectionQuick || wideMultiTight;
  var keys = ctx.keys;
  var count = ctx.count;
  var wallBudget = ctx.wallBudget;
  var pool = ctx.pool;
  var fetchN = ctx.fetchN;
  var LR_CAP = ctx.LR_CAP;
  var CONCURRENCY = ctx.CONCURRENCY;
  var maxTotal = ctx.maxTotal;
  var peekAssemblyState = ctx.peekAssemblyState;
  var totalBuckets = ctx.totalBuckets;
  var allowMoreApiWork = ctx.allowMoreApiWork;
  var emitPartialMaybeShortcutSearch = ctx.emitPartialMaybeShortcutSearch;
  var doneResult = ctx.doneResult;
  var syncHardUntil = ctx.syncHardUntil;
  var setRelaxMultiFill = ctx.setRelaxMultiFill;
  var setDesperateMode = ctx.setDesperateMode;
  var syncBulkDesperateRelax = ctx.syncBulkDesperateRelax;
  var sampler = ctx.sampler;
  var sourcesToQuery = ctx.sourcesToQuery;
  var shuffle = ctx.shuffle;
  var pinInternetArchiveLastOn = ctx.pinInternetArchiveLastOn;
  var nextQuerySeq = ctx.nextQuerySeq;
  var emitQueryStart = ctx.emitQueryStart;
  var fetchRijks = ctx.fetchRijks;
  var timedQueryInstrumented = ctx.timedQueryInstrumented;
  var bucketAdd = ctx.bucketAdd;
  var emitProgress = ctx.emitProgress;
  var runTasksChunked = ctx.runTasksChunked;
  var shouldAbortTasks = ctx.shouldAbortTasks;
  var assembledShortOfCount = ctx.assembledShortOfCount;
  var bulkPastSaturationWall = ctx.bulkPastSaturationWall;
  var ensureBulkSaturationClock = ctx.ensureBulkSaturationClock;
  var sourcesForTheme = ctx.sourcesForTheme;
  var sourcesForThemeZeroBucketFirst = ctx.sourcesForThemeZeroBucketFirst;
  var reshuffleRotSources = ctx.reshuffleRotSources;
  var fetcherHasAnyBucket = ctx.fetcherHasAnyBucket;
  var makeTask = ctx.makeTask;

  // Single-archive saturation: relevance-off waves until `count` unique rows or absolute time cap (~98s from start).
  if (singleArchive && !peekAssemblyState().sat) {
    wallBudget.lateSaturationPhase = true;
    setRelaxMultiFill(true);
    try {
      var fillRound = 0;
      while (fillRound < SATURATION_LOOP_FAILSAFE && allowMoreApiWork()) {
        var _psFill = peekAssemblyState();
        if (_psFill.sat) break;
        if (!(_psFill.len < count || totalBuckets() < maxTotal * 12)) break;
        if (emitPartialMaybeShortcutSearch()) return doneResult();
        fillRound++;
        setDesperateMode(fillRound > 80);
        syncBulkDesperateRelax();
        try {
          wallBudget.hardUntil = Math.max(wallBudget.hardUntil, Date.now() + 35000);
          syncHardUntil();
          pool.clearSourceCaps();
          var fillTasks = [];
          var fillN = Math.min(500, fetchN * 6 + count * 2);
          var fillCap = Math.max(12000, LR_CAP);
          var gapFillS = Math.max(0, count - _psFill.len);
          var fillTermsPerThemeS = gapFillS <= 0 ? 1 : Math.min(32, Math.max(1, Math.ceil(gapFillS / Math.max(keys.length, 1))));
          var kOrderS = keys.slice();
          shuffle(kOrderS);
          kOrderS.forEach(function(k) {
            for (var fts = 0; fts < fillTermsPerThemeS; fts++) {
              var termF = sampler.randTerm(k);
              var srcWaveS = sourcesToQuery.slice();
              shuffle(srcWaveS);
              pinInternetArchiveLastOn(srcWaveS);
              srcWaveS.forEach(function(fn_) {
                fillTasks.push(function() {
                  var qSeq = nextQuerySeq();
                  emitQueryStart(fn_, k, termF, qSeq);
                  var args = (fn_ === fetchRijks) ? [termF, fillN, k] : [termF, fillN];
                  return timedQueryInstrumented(fn_, args, fillCap).then(function(set) {
                    var before = totalBuckets();
                    set.forEach(function(w){ bucketAdd(w, k, termF, true, fn_); });
                    var added = totalBuckets() - before;
                    emitProgress(fn_, k, termF, added, qSeq);
                  });
                });
              });
            }
          });
          if (fillTasks.length) {
            if (!singleArchive) shuffle(fillTasks);
            var fillConc = Math.min(CONCURRENCY, 32);
            var fillChunkSz = 24;
            if (fillTasks.length > fillChunkSz) {
              if (await runTasksChunked(fillTasks, fillConc, fillChunkSz)) return doneResult();
            } else {
              await withConcurrency(fillTasks, fillConc, shouldAbortTasks);
            }
          }
          if (emitPartialMaybeShortcutSearch()) return doneResult();
        } finally {
          setDesperateMode(false);
          syncBulkDesperateRelax();
        }
      }
    } finally {
      setRelaxMultiFill(false);
      wallBudget.lateSaturationPhase = false;
    }
  }

  // Multi-archive saturation: relevance-off top-up until `count` rows or round cap (single-archive had this; multi did not).
  if (!singleArchive && assembledShortOfCount() && !bulkPastSaturationWall()) {
    wallBudget.hardUntil = Math.max(wallBudget.hardUntil, Date.now() + 60000);
    syncHardUntil();
    wallBudget.lateSaturationPhase = true;
    setRelaxMultiFill(true);
    try {
      ensureBulkSaturationClock();
      var fillRoundM = 0;
      var _fillMaxM = bulkRecallMode
        ? MULTI_SAT_FILL_MAX_ROUNDS.bulk
        : (satTight ? MULTI_SAT_FILL_MAX_ROUNDS.sectionQuick : MULTI_SAT_FILL_MAX_ROUNDS.default);
      while (
        Date.now() < wallBudget.allowWorkAbsoluteEnd &&
        assembledShortOfCount() &&
        !bulkPastSaturationWall() &&
        fillRoundM < _fillMaxM &&
        allowMoreApiWork()
      ) {
        if (emitPartialMaybeShortcutSearch()) return doneResult();
        fillRoundM++;
        wallBudget.hardUntil = Math.max(wallBudget.hardUntil, Date.now() + 50000);
        syncHardUntil();
        pool.clearSourceCaps();
        pool.clearArtistCaps();
        var fillTasksM = [];
        var fillNM = Math.min(500, fetchN * 10 + count * 4);
        var fillCapM = Math.max(14000, LR_CAP);
        var gapFillM = Math.max(0, count - peekAssemblyState().len);
        // ceil(gap/N) alone yielded ~2 stripes at 29/48×17 themes — too few distinct queries per wave to grow the pool.
        var fillTermsPerThemeM = gapFillM <= 0 ? 1 : Math.min(48, Math.max(4, Math.ceil(gapFillM / Math.max(keys.length, 1)) + 4));
        if (bulkRecallMode && count >= 48) {
          fillTermsPerThemeM = Math.min(48, Math.max(fillTermsPerThemeM, 6, Math.ceil((gapFillM * 2) / Math.max(keys.length, 1))));
        }
        if (!bulkRecallMode && wideMultiTight && gapFillM > 0) {
          var _tightFillM = Math.max(2, Math.min(8, Math.ceil(gapFillM / Math.max(keys.length, 1)) + (gapFillM <= 12 ? 1 : 3)));
          fillTermsPerThemeM = Math.min(fillTermsPerThemeM, _tightFillM);
        }
        var kOrderM = keys.slice();
        shuffle(kOrderM);
        reshuffleRotSources();
        var maxLenM = sourcesToQuery.length;
        if (bulkRecallMode && !singleArchive) {
          for (var ftm = 0; ftm < fillTermsPerThemeM; ftm++) {
            var termMK = {};
            kOrderM.forEach(function(k) {
              termMK[k] = sampler.bulkFillTermPick(k, ftm + fillRoundM * 48);
            });
            var _srcOrderEndgameM = fillRoundM >= 2 ? sourcesForThemeZeroBucketFirst : sourcesForTheme;
            for (var siM = 0; siM < maxLenM; siM++) {
              kOrderM.forEach(function(k) {
                var fn_ = _srcOrderEndgameM(k)[siM];
                if (!fn_) return;
                var termF = termMK[k];
                fillTasksM.push(function() {
                  var qSeq = nextQuerySeq();
                  emitQueryStart(fn_, k, termF, qSeq);
                  var args = (fn_ === fetchRijks) ? [termF, fillNM, k] : [termF, fillNM];
                  return timedQueryInstrumented(fn_, args, fillCapM).then(function(set) {
                    var before = totalBuckets();
                    set.forEach(function(w){ bucketAdd(w, k, termF, true, fn_); });
                    var added = totalBuckets() - before;
                    emitProgress(fn_, k, termF, added, qSeq);
                  });
                });
              });
            }
          }
        } else {
          kOrderM.forEach(function(k) {
            for (var ftm = 0; ftm < fillTermsPerThemeM; ftm++) {
              var termF = sampler.bulkFillTermPick(k, ftm + fillRoundM * 48);
              var srcWaveM = sourcesToQuery.slice();
              shuffle(srcWaveM);
              pinInternetArchiveLastOn(srcWaveM);
              srcWaveM.forEach(function(fn_) {
                fillTasksM.push(function() {
                  var qSeq = nextQuerySeq();
                  emitQueryStart(fn_, k, termF, qSeq);
                  var args = (fn_ === fetchRijks) ? [termF, fillNM, k] : [termF, fillNM];
                  return timedQueryInstrumented(fn_, args, fillCapM).then(function(set) {
                    var before = totalBuckets();
                    set.forEach(function(w){ bucketAdd(w, k, termF, true, fn_); });
                    var added = totalBuckets() - before;
                    emitProgress(fn_, k, termF, added, qSeq);
                  });
                });
              });
            }
          });
        }
        if (fillTasksM.length) {
          if (!(bulkRecallMode && !singleArchive)) shuffle(fillTasksM);
          var fillConcM = Math.min(CONCURRENCY, 32);
          var fillChunkSzM = 24;
          if (fillTasksM.length > fillChunkSzM) {
            if (await runTasksChunked(fillTasksM, fillConcM, fillChunkSzM)) return doneResult();
          } else {
            await withConcurrency(fillTasksM, fillConcM, shouldAbortTasks);
          }
        }
        if (emitPartialMaybeShortcutSearch()) return doneResult();
      }
    } finally {
      setRelaxMultiFill(false);
      wallBudget.lateSaturationPhase = false;
    }
  }

  // Targeted wave for APIs that never landed a row — and when the *unique* pool is critically short even
  // if 6+ museums already contributed (rescue was skipped → 30/48 with overlapping Europeana/Met hits).
  if (!singleArchive && assembledShortOfCount() && !bulkPastSaturationWall()) {
    var missingFetchers = sourcesToQuery.filter(function(fn) { return !fetcherHasAnyBucket(fn); });
    var poolCriticallyShort = totalBuckets() < Math.ceil(count * 0.72);
    if (missingFetchers.length || (bulkRecallMode && poolCriticallyShort)) {
      var rescueTargets = missingFetchers.length ? missingFetchers : sourcesToQuery.slice();
      wallBudget.hardUntil = Math.max(wallBudget.hardUntil, Date.now() + 60000);
      syncHardUntil();
      wallBudget.lateSaturationPhase = true;
      setRelaxMultiFill(true);
      try {
        ensureBulkSaturationClock();
        var rescueTasks = [];
        var rescueN = Math.min(480, fetchN * 5);
        var rescueK = keys.slice();
        var rescueTerms = Math.min(missingFetchers.length ? 4 : 14, Math.max(2, Math.ceil(count / Math.max(rescueTargets.length, 6))));
        if (bulkRecallMode && poolCriticallyShort) {
          rescueTerms = Math.min(18, Math.max(rescueTerms, 10));
        }
        var Lr = rescueK.length, Mr = rescueTargets.length;
        for (var rt = 0; rt < rescueTerms; rt++) {
          for (var q = 0; q < Lr * Mr; q++) {
            var fnR = rescueTargets[q % Mr];
            var kR = rescueK[Math.floor(q / Mr) % Lr];
            var termR = sampler.bulkFillTermPick(kR, rt + 7 + q);
            rescueTasks.push(makeTask(fnR, kR, termR, LR_CAP, true, rescueN));
          }
        }
        if (rescueTasks.length) {
          if (!(bulkRecallMode && !singleArchive)) shuffle(rescueTasks);
          var rConc = Math.min(CONCURRENCY, 28);
          var rChunk = 20;
          if (rescueTasks.length > rChunk) {
            if (await runTasksChunked(rescueTasks, rConc, rChunk)) return doneResult();
          } else {
            await withConcurrency(rescueTasks, rConc, shouldAbortTasks);
          }
        }
        if (emitPartialMaybeShortcutSearch()) return doneResult();
      } finally {
        setRelaxMultiFill(false);
        wallBudget.lateSaturationPhase = false;
      }
    }
  }

  // Escalation: extra waves with desperateMode (date + cap relax) until `count` or absolute wall / wave cap.
  if (!singleArchive && assembledShortOfCount() && !bulkPastSaturationWall()) {
    try {
      ensureBulkSaturationClock();
      wallBudget.lateSaturationPhase = true;
      var desperateWave = 0;
      var _desperateMax = bulkRecallMode
        ? MULTI_DESPERATE_MAX_WAVES.bulk
        : (satTight ? MULTI_DESPERATE_MAX_WAVES.sectionQuick : MULTI_DESPERATE_MAX_WAVES.default);
      while (
        Date.now() < wallBudget.allowWorkAbsoluteEnd &&
        assembledShortOfCount() &&
        !bulkPastSaturationWall() &&
        desperateWave < _desperateMax &&
        allowMoreApiWork()
      ) {
        desperateWave++;
        setDesperateMode(true);
        syncBulkDesperateRelax();
        setRelaxMultiFill(true);
        wallBudget.hardUntil = Math.max(wallBudget.hardUntil, Date.now() + 55000);
        syncHardUntil();
        try {
          pool.clearSourceCaps();
          pool.clearArtistCaps();
          var fillTasksD = [];
          var fillND = Math.min(520, fetchN * 12 + count * 6);
          var fillCapD = Math.max(16000, LR_CAP);
          var gapD = Math.max(0, count - peekAssemblyState().len);
          var termsPerD = gapD <= 0 ? 1 : Math.min(32, Math.max(3, Math.ceil(gapD / Math.max(keys.length, 1)) + 3));
          if (bulkRecallMode && count >= 48) {
            termsPerD = Math.min(32, Math.max(termsPerD, 6, Math.ceil((gapD * 1.5) / Math.max(keys.length, 1))));
          }
          if (!bulkRecallMode && wideMultiTight && gapD > 0) {
            var _tightD = Math.max(2, Math.min(8, Math.ceil(gapD / Math.max(keys.length, 1)) + (gapD <= 12 ? 1 : 3)));
            termsPerD = Math.min(termsPerD, _tightD);
          }
          var kOrdD = keys.slice();
          shuffle(kOrdD);
          reshuffleRotSources();
          var maxLenD = sourcesToQuery.length;
          if (bulkRecallMode && !singleArchive) {
            for (var td = 0; td < termsPerD; td++) {
              var termDK = {};
              kOrdD.forEach(function(k) {
                termDK[k] = sampler.bulkFillTermPick(k, td + desperateWave * 32);
              });
              var _srcOrderEndgameD = desperateWave >= 2 ? sourcesForThemeZeroBucketFirst : sourcesForTheme;
              for (var siD = 0; siD < maxLenD; siD++) {
                kOrdD.forEach(function(k) {
                  var fn_ = _srcOrderEndgameD(k)[siD];
                  if (!fn_) return;
                  var termD = termDK[k];
                  fillTasksD.push(function() {
                    var qSeq = nextQuerySeq();
                    emitQueryStart(fn_, k, termD, qSeq);
                    var args = (fn_ === fetchRijks) ? [termD, fillND, k] : [termD, fillND];
                    return timedQueryInstrumented(fn_, args, fillCapD).then(function(set) {
                      var before = totalBuckets();
                      set.forEach(function(w){ bucketAdd(w, k, termD, true, fn_); });
                      var added = totalBuckets() - before;
                      emitProgress(fn_, k, termD, added, qSeq);
                    });
                  });
                });
              }
            }
          } else {
            kOrdD.forEach(function(k) {
              for (var td = 0; td < termsPerD; td++) {
                var termD = sampler.bulkFillTermPick(k, td + desperateWave * 32);
                var swD = sourcesToQuery.slice();
                shuffle(swD);
                pinInternetArchiveLastOn(swD);
                swD.forEach(function(fn_) {
                  fillTasksD.push(function() {
                    var qSeq = nextQuerySeq();
                    emitQueryStart(fn_, k, termD, qSeq);
                    var args = (fn_ === fetchRijks) ? [termD, fillND, k] : [termD, fillND];
                    return timedQueryInstrumented(fn_, args, fillCapD).then(function(set) {
                      var before = totalBuckets();
                      set.forEach(function(w){ bucketAdd(w, k, termD, true, fn_); });
                      var added = totalBuckets() - before;
                      emitProgress(fn_, k, termD, added, qSeq);
                    });
                  });
                });
              }
            });
          }
          if (fillTasksD.length) {
            if (!(bulkRecallMode && !singleArchive)) shuffle(fillTasksD);
            var fillConcD = Math.min(CONCURRENCY, 32);
            var fillChunkD = 24;
            if (fillTasksD.length > fillChunkD) {
              if (await runTasksChunked(fillTasksD, fillConcD, fillChunkD)) return doneResult();
            } else {
              await withConcurrency(fillTasksD, fillConcD, shouldAbortTasks);
            }
          }
          if (emitPartialMaybeShortcutSearch()) return doneResult();
        } finally {
          setDesperateMode(false);
          syncBulkDesperateRelax();
          setRelaxMultiFill(false);
        }
      }
    } finally {
      wallBudget.lateSaturationPhase = false;
    }
  }
}

module.exports = { runSaturationPreCatPhases, SATURATION_LOOP_FAILSAFE };
