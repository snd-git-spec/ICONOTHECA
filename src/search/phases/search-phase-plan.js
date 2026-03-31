'use strict';

const { runBulkMandatoryBootstrapPass } = require('./bootstrap');
const { runLatticeWaves } = require('./lattice');
const { runBulkVocabFileSweep } = require('./vocab-sweep');
const { runBulkLabelCoverageSweep } = require('./label-sweep');
const { runPass1Rounds } = require('./pass1');
const { runPass2Section } = require('./pass2');
const { runLastResortRounds } = require('./last-resort');

async function runSeedPhase(ctx) {
  if (ctx.phasePlan.bootstrapEnabled && !ctx.stopEarly) {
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
