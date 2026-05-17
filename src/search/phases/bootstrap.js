'use strict';

const { withConcurrency } = require('../orchestration/concurrency');
const { sectionHasPacificOceaniaThemes } = require('../orchestration/source-selector');
const tepapaThemeEntry = require('../../config/tepapa-theme-entry-points');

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
    // Heavy IIIF / slow JSON chains — starve first paint if they win early rotation slots.
    fetchGetty: true,
    fetchYale: true,
    fetchBritishMuseumGetty: true,
    fetchHistorypin: true,
  };

  if (singleArchive || stopEarly) return false;
  var fewMultiWide = !singleArchive && N >= 3 && N <= 8;
  var fewThemesBootstrap = !singleArchive && ctx.fewThemes && N >= 2 && N <= 8;
  /** One theme × all archives: seed with systematic terms before P1 — otherwise niche rand picks strand pool=0. */
  var ultraSingleAllArchives = !singleArchive && N === 1;
  if (!bulkRecallMode && !sectionQuick && !fewMultiWide && !ultraSingleAllArchives && !fewThemesBootstrap) {
    return false;
  }
  if (gridAssemblyFull()) return false;
  if (Date.now() >= wallBudget.allowWorkAbsoluteEnd) return false;
  reshuffleRotSources();
  var bootTasks = [];
  var maxLenB = sourcesToQuery.length;
  var bootKeyOrder = keys.slice();
  shuffle(bootKeyOrder);
  // SectionQuick / fewMultiWide / 2–8 themes: anchors first, **interleaved per theme** (see anchor loop below).
  var anchorTaskCount = 0;
  if (sectionQuick || fewMultiWide || fewThemesBootstrap || ultraSingleAllArchives) {
    var anchorByName = Object.create(null);
    for (var ax = 0; ax < sourcesToQuery.length; ax++) {
      var sfx = sourcesToQuery[ax];
      if (sfx && sfx.name) anchorByName[sfx.name] = sfx;
    }
    // Order matters: Commons uses a global 3–4 wide queue — old order was **all themes × Wikimedia first**,
    // so N wiki tasks serialized through tiny parallelism and first pool rows waited ~30s. Interleave **per theme**:
    // each theme hits Flickr/Europeana/Met alongside one Commons slot so fast APIs fill the pool immediately.
    // Put Flickr + Europeana before Wikimedia in the anchor list (still one row per theme per anchor).
    var anchorNames = ['fetchFlickrCommons', 'fetchEuropeana', 'fetchMet', 'fetchWikimedia', 'fetchDPLA'];
    if (sectionHasPacificOceaniaThemes(keys, ctx.THEMES)) {
      anchorNames = anchorNames.concat(['fetchDigitalNZ']);
      if (tepapaThemeEntry.tepapaFetcherAllowedForThemeKeys(keys)) {
        anchorNames = anchorNames.concat(['fetchTePapa']);
      }
    }
    for (var ak = 0; ak < bootKeyOrder.length; ak++) {
      var aKey = bootKeyOrder[ak];
      for (var al = 0; al < anchorNames.length; al++) {
        var aFn = anchorByName[anchorNames[al]];
        if (!aFn) continue;
        var qA = sampler.nextBulkSystematicTerm(aKey);
        bootTasks.push(makeTask(aFn, aKey, qA, P1_PASS_CAP, true, fetchN_P1, true));
      }
    }
    anchorTaskCount = bootTasks.length;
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
  var countTarget = ctx.count;
  var poolStillShortOfGrid =
    typeof countTarget === 'number' &&
    countTarget > 0 &&
    typeof ctx.totalBuckets === 'function' &&
    ctx.totalBuckets() < countTarget;
  var bootWideStream = sectionQuick || fewMultiWide || fewThemesBootstrap || ultraSingleAllArchives;
  /** Stop spawning more bootstrap HTTP once the raw pool is deep enough — Pass1 continues the run. */
  function shouldStopBootstrap() {
    if (shouldAbortTasks()) return true;
    if (typeof ctx.totalBuckets !== 'function') return false;
    var tb = ctx.totalBuckets();
    if (ctx.discoverProfile && ctx.discoverProfile.skipBootstrapIfPoolAtLiftoff) {
      var liftoff = ctx.discoverProfile.poolLiftoffThreshold || 12;
      if (tb >= liftoff) return true;
    }
    if (!bootWideStream || !wideBoot) return false;
    var ct = typeof countTarget === 'number' && countTarget > 0 ? countTarget : 24;
    var enough = Math.min(280, Math.max(96, ct * 4));
    if (tb >= enough) return true;
    return false;
  }
  // Single-theme × all archives: run anchor tasks (Flickr/Europeana/Met/Wiki/DPLA) unconditionally
  // so they always get a systematic term query before the liftoff-gated perThemeBootstrap runs.
  // Without this split, fast-wave adding 4+ rows caused liftoff=6 to fire after 2 anchor tasks,
  // leaving the remaining 3 anchors + all per-theme sources without any bootstrap query.
  if (ultraSingleAllArchives && anchorTaskCount > 0) {
    var anchorSlice = bootTasks.slice(0, anchorTaskCount);
    var perThemeSlice = bootTasks.slice(anchorTaskCount);
    var ultraConc = Math.min(14, Math.max(10, CONCURRENCY));
    if (anchorSlice.length && (allowMoreApiWork() || !peekAssemblyState().sat || poolStillShortOfGrid)) {
      await withConcurrency(anchorSlice, ultraConc, shouldAbortTasks);
      if (emitPartialMaybeShortcutSearch()) return true;
    }
    if (perThemeSlice.length && (allowMoreApiWork() || !peekAssemblyState().sat || poolStillShortOfGrid)) {
      await withConcurrency(perThemeSlice, ultraConc, shouldStopBootstrap);
      if (emitPartialMaybeShortcutSearch()) return true;
    }
    return false;
  }
  if (bootTasks.length > bChunk && !bootWideStream) {
    if (await runTasksChunked(bootTasks, bConc, bChunk)) return true;
  } else if (bootTasks.length) {
    // sectionQuick / fewMultiWide: one queue (see pass1) — chunked bootstrap blocked streaming the same way.
    if (allowMoreApiWork() || !peekAssemblyState().sat || poolStillShortOfGrid) {
      await withConcurrency(bootTasks, bConc, shouldStopBootstrap);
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
