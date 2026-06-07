'use strict';

/**
 * Theme-count bands (multi-archive). SA = single-archive mode.
 * @param {number} N
 * @param {boolean} singleArchive
 * @returns {'SA'|'A'|'B'|'C'|'D'|'E'}
 */
function getThemeBand(N, singleArchive) {
  if (singleArchive) return 'SA';
  if (N === 1) return 'A';
  if (N === 2) return 'B';
  if (N >= 3 && N <= 8) return 'C';
  if (N >= 9 && N <= 56) return 'D';
  return 'E';
}

/** @param {number} count */
function getGridBand(count) {
  var c = Math.max(1, count | 0);
  if (c <= 24) return 'G1';
  if (c < 48) return 'G2';
  return 'G3';
}

/** @param {number} count */
function poolLiftoffThreshold(count) {
  return Math.min(12, Math.max(1, count | 0 || 24));
}

/**
 * Apply band-aware orchestration overrides to a buildSearchConfig result (mutates cfg).
 * @param {object} cfg
 * @param {{ N: number, count: number, singleArchive: boolean, continuation: boolean }} ctx
 */
function applyDiscoverProfile(cfg, ctx) {
  var count = ctx.count;
  var singleArchive = ctx.singleArchive;
  var continuation = !!ctx.continuation;
  var band = getThemeBand(ctx.N, singleArchive);
  var grid = getGridBand(count);
  var liftoff = poolLiftoffThreshold(count);

  var keys = ctx.keys || [];
  var mesoamericanSingle =
    keys.length === 1 && (keys[0] === 'mesoamerican' || keys[0] === 'mesoamerican_expanded');

  var profile = {
    themeBand: band,
    gridBand: grid,
    poolLiftoffThreshold: liftoff,
    fastWaveSkipRel: band === 'A' && !mesoamericanSingle,
    /** Band A: fast wave alone is not enough — always run anchor bootstrap unless pool already assembles rows. */
    skipBootstrapIfPoolAtLiftoff: !singleArchive && band !== 'E' && band !== 'A',
    bootstrapEnabledOverride: null,
    suppressIndexUltraFocusClamp: false,
  };

  if (!singleArchive) {
    if (band === 'A') {
      if (grid === 'G1') {
        cfg.uxSearchWallMs = count <= 12 ? 48000 : 56000;
        cfg.P1_ROUNDS = Math.max(cfg.P1_ROUNDS, count <= 12 ? 3 : 4);
        cfg.P1_TERMS_PER_ROUND = Math.max(cfg.P1_TERMS_PER_ROUND, count <= 12 ? 4 : 5);
        cfg.P1_PASS_CAP = Math.max(cfg.P1_PASS_CAP, 11000);
        cfg.P1_CAP = Math.max(cfg.P1_CAP, 12000);
        cfg.LR_ROUNDS_USE = Math.min(Math.max(cfg.LR_ROUNDS_USE, 4), 5);
        cfg.wikiTimedQueryCap = Math.max(cfg.wikiTimedQueryCap, 58000);
        profile.suppressIndexUltraFocusClamp = true;
      }
      if (!continuation) {
        profile.poolLiftoffThreshold = Math.min(6, liftoff);
      }
    } else if (band === 'B' && grid === 'G1' && !continuation) {
      cfg.uxSearchWallMs = Math.max(cfg.uxSearchWallMs, 60000);
    } else if (band === 'C' && grid === 'G1' && !continuation) {
      cfg.uxSearchWallMs = Math.min(cfg.uxSearchWallMs, 88000);
    } else if (band === 'D' && grid === 'G1' && !continuation) {
      cfg.uxSearchWallMs = Math.min(cfg.uxSearchWallMs, 100000);
    }

    if (continuation && (grid === 'G2' || grid === 'G3')) {
      if (band === 'A' || band === 'B') {
        cfg.P1_ROUNDS = Math.min(6, Math.max(4, cfg.P1_ROUNDS));
        cfg.P1_TERMS_PER_ROUND = Math.max(3, Math.min(5, cfg.P1_TERMS_PER_ROUND));
        cfg.LR_ROUNDS_USE = Math.min(7, Math.max(5, cfg.LR_ROUNDS_USE));
      }
      if (band === 'C') {
        cfg.P1_ROUNDS = Math.min(6, Math.max(4, cfg.P1_ROUNDS));
        cfg.P1_TERMS_PER_ROUND = Math.max(3, Math.min(4, cfg.P1_TERMS_PER_ROUND));
        cfg.LR_ROUNDS_USE = Math.min(7, Math.max(5, cfg.LR_ROUNDS_USE));
      }
      if (band === 'D') {
        cfg.P1_ROUNDS = Math.min(6, Math.max(4, cfg.P1_ROUNDS));
        cfg.LR_ROUNDS_USE = Math.min(7, Math.max(5, cfg.LR_ROUNDS_USE));
      }
      if (grid === 'G3' && (band === 'C' || band === 'D')) {
        cfg.P1_ROUNDS = Math.min(cfg.P1_ROUNDS, 6);
        cfg.LR_ROUNDS_USE = Math.min(cfg.LR_ROUNDS_USE, 7);
      }
    }
  }

  cfg.hardCeilingMs = cfg.uxSearchWallMs;
  cfg.discoverProfile = profile;
  return profile;
}

function poolAtOrAboveLiftoff(ctx) {
  var p = ctx.discoverProfile;
  var want = p && p.poolLiftoffThreshold != null ? p.poolLiftoffThreshold : 12;
  var asmMin = Math.min(4, want);
  if (typeof ctx.assembleResults === 'function') {
    try {
      if (ctx.assembleResults(Math.min(want, 24)).length >= asmMin) return true;
    } catch (e) {}
  }
  if (typeof ctx.totalBuckets !== 'function') return false;
  return ctx.totalBuckets() >= want;
}

module.exports = {
  getThemeBand,
  getGridBand,
  poolLiftoffThreshold,
  applyDiscoverProfile,
  poolAtOrAboveLiftoff,
};
