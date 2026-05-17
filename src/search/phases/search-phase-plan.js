'use strict';

const { runDiscoverFastWave } = require('./discover-fast-wave');
const { runBulkMandatoryBootstrapPass } = require('./bootstrap');
const { poolAtOrAboveLiftoff } = require('../orchestration/discover-profile');
const { runLatticeWaves } = require('./lattice');
const { runBulkVocabFileSweep } = require('./vocab-sweep');
const { runBulkLabelCoverageSweep } = require('./label-sweep');
const { runPass1Rounds } = require('./pass1');
const { runPass2Section } = require('./pass2');
const { runLastResortRounds } = require('./last-resort');

async function runSeedPhase(ctx) {
  if (!ctx.continuation && ctx.phasePlan.discoverFastWaveEnabled && !ctx.stopEarly) {
    if (await runDiscoverFastWave(ctx)) return true;
    // Fast wave uses one narrow systematic term per source; empty returns should not count against
    // sources in P1 where fresh terms are used. Reset dry-add counters so P1 starts clean.
    if (typeof ctx.resetFetcherDryAdds === 'function') ctx.resetFetcherDryAdds();
  }
  var runBootstrap = !ctx.continuation && ctx.phasePlan.bootstrapEnabled && !ctx.stopEarly;
  if (runBootstrap && ctx.discoverProfile && ctx.discoverProfile.skipBootstrapIfPoolAtLiftoff && poolAtOrAboveLiftoff(ctx)) {
    runBootstrap = false;
  }
  if (runBootstrap) {
    if (await runBulkMandatoryBootstrapPass(ctx)) return true;
  }
  if (ctx.phasePlan.latticeEnabled) {
    if (await runLatticeWaves(ctx)) return true;
  }
  if (ctx.phasePlan.preP1VocabEnabled) {
    if (await runBulkVocabFileSweep(ctx, 'preP1')) return true;
  }
  if (ctx.phasePlan.labelSweepEnabled) {
    if (await runBulkLabelCoverageSweep(ctx, 'preP1')) return true;
  }
  return false;
}

async function runFillPhase(ctx) {
  if (await runPass1Rounds(ctx)) return true;
  if (ctx.phasePlan.labelSweepEnabled) {
    if (await runBulkLabelCoverageSweep(ctx, 'postP1')) return true;
  }
  return false;
}

async function runTopUpPhase(ctx) {
  if (await runPass2Section(ctx)) return true;
  if (ctx.phasePlan.postP2BulkEnabled && !ctx.stopEarly) {
    if (await runBulkVocabFileSweep(ctx, 'postP2')) return true;
    if (ctx.phasePlan.labelSweepEnabled && ctx.N <= 14 && (await runBulkLabelCoverageSweep(ctx, 'postP2'))) return true;
  }
  if (await runLastResortRounds(ctx)) return true;
  if (ctx.phasePlan.postP2BulkEnabled && !ctx.stopEarly) {
    if (await runBulkVocabFileSweep(ctx, 'postLR')) return true;
    if (ctx.phasePlan.labelSweepEnabled && ctx.N <= 14 && (await runBulkLabelCoverageSweep(ctx, 'postLR'))) return true;
    if (ctx.phasePlan.postLRDeepEnabled) {
      ctx.pool.markAssemblyCacheDirty();
      if (ctx.assembleResults(ctx.count).length < ctx.count) {
        if (await runBulkVocabFileSweep(ctx, 'postLRdeep')) return true;
      }
    }
  }
  return false;
}

module.exports = {
  runSeedPhase,
  runFillPhase,
  runTopUpPhase,
};
