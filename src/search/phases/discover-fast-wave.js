'use strict';

const s = require('../../sources');
const { withConcurrency } = require('../orchestration/concurrency');
const { pickMuseumRingSlice, mosaicShuffle } = require('../../slideshow-random');

var DISCOVER_FAST_WAVE_MS = 3600;
var DISCOVER_FAST_FETCH_N = 16;

function discoverFastWaveFetchers(themeCount) {
  var museums = pickMuseumRingSlice(themeCount === 1 ? 5 : 6, 1);
  var r = [s.fetchWikimedia, s.fetchEuropeana];
  if (themeCount === 1) r.push(s.fetchFlickrCommons);
  r = r.concat(museums);
  mosaicShuffle(r);
  return r;
}

/**
 * Mosaic-shaped parallel seed: Wiki + Europeana + museums in one wide wave (first paint in ~3–4s).
 * @returns {Promise<boolean>} true → caller should return doneResult()
 */
async function runDiscoverFastWave(ctx) {
  if (ctx.singleArchive || ctx.stopEarly) return false;
  if (!ctx.keys || !ctx.keys.length) return false;
  if (ctx.gridAssemblyFull && ctx.gridAssemblyFull()) return false;
  if (Date.now() >= ctx.wallBudget.allowWorkAbsoluteEnd) return false;

  var keys = ctx.keys.slice();
  ctx.shuffle(keys);
  var fetchers = discoverFastWaveFetchers(ctx.keys.length);
  var makeTask = ctx.makeTask;
  var cap = DISCOVER_FAST_WAVE_MS;
  var rowN = Math.min(
    DISCOVER_FAST_FETCH_N,
    ctx.fetchN_P1 != null ? ctx.fetchN_P1 : DISCOVER_FAST_FETCH_N
  );
  var tasks = [];
  var i;
  var tk;
  var term;
  var skipRel = !!(ctx.discoverProfile && ctx.discoverProfile.fastWaveSkipRel);
  for (i = 0; i < fetchers.length; i++) {
    tk = keys[i % keys.length];
    term = ctx.sampler.nextBulkSystematicTerm(tk);
    tasks.push(makeTask(fetchers[i], tk, term, cap, skipRel, rowN, true));
  }
  if (!tasks.length) return false;

  var countTarget = ctx.count;
  function shouldStopFast() {
    if (ctx.shouldAbortTasks()) return true;
    if (typeof ctx.totalBuckets !== 'function') return false;
    var tb = ctx.totalBuckets();
    var want = Math.min(6, typeof countTarget === 'number' && countTarget > 0 ? countTarget : 24);
    if (tb < Math.min(4, want)) return false;
    if (typeof ctx.assembleResults === 'function') {
      try {
        if (ctx.assembleResults(Math.min(8, countTarget || 24)).length >= Math.min(3, want)) return true;
      } catch (eAsm) {}
    }
    if (typeof ctx.distinctSourcesInBuckets === 'function') {
      return ctx.distinctSourcesInBuckets() >= 2 && tb >= want;
    }
    return tb >= want;
  }

  console.log('[doSearch] discoverFastWave tasks=' + tasks.length + ' themes=' + ctx.keys.length);
  if (ctx.allowMoreApiWork() || !ctx.peekAssemblyState().sat) {
    await withConcurrency(tasks, Math.min(14, tasks.length), shouldStopFast);
    if (ctx.emitPartialMaybeShortcutSearch()) return true;
  }
  return false;
}

module.exports = {
  runDiscoverFastWave,
  DISCOVER_FAST_WAVE_MS,
  DISCOVER_FAST_FETCH_N,
  discoverFastWaveFetchers,
};
