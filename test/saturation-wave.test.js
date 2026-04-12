'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { runMandatoryStragglerWaves } = require('../src/search/phases/saturation/wave');

test('runMandatoryStragglerWaves: no-op for single-archive', async () => {
  var called = false;
  await runMandatoryStragglerWaves({
    singleArchive: true,
    bulkRecallMode: false,
    keys: ['a'],
    count: 12,
    wallBudget: { lateSaturationPhase: false, allowWorkAbsoluteEnd: Date.now() + 999999, uxHardEnd: Date.now() + 999999 },
    pool: { markAssemblyCacheDirty: function() {} },
    searchT0: Date.now() - 999,
    sourcesToQuery: [],
    fetcherAttempted: {},
    fetcherHasAnyBucket: function() { return false; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    distinctRecordSourcesInAssembly: function() { return 0; },
    minDistinctSourcesForGrid: function() { return 3; },
    bulkPastSaturationWall: function() { return false; },
    ensureBulkSaturationClock: function() { called = true; },
    LR_CAP: 10000,
    fetchN: 24,
    CONCURRENCY: 4,
    shouldAbortTasks: function() { return false; },
    makeTask: function() { return function() {}; },
    sampler: {},
    emitPartialIfBetter: function() {},
    setRelaxMultiFill: function() {},
    setMandatoryStragglerStats: function() {},
  });
  assert.strictEqual(called, false);
});

test('runMandatoryStragglerWaves: bulk closeEnough breaks late waves', async () => {
  var calls = 0;
  var exitReason = null;
  var count = 48;
  var assembled = new Array(45).fill(0).map(function(_, i) {
    return { source: (i % 3) === 0 ? 'A' : (i % 3) === 1 ? 'B' : 'C' };
  });
  await runMandatoryStragglerWaves({
    singleArchive: false,
    bulkRecallMode: true,
    keys: ['a','b','c','d','e','f'],
    count: count,
    wallBudget: { lateSaturationPhase: false, allowWorkAbsoluteEnd: Date.now() + 999999, uxHardEnd: Date.now() + 999999 },
    pool: { markAssemblyCacheDirty: function() {} },
    searchT0: Date.now() - 65000,
    sourcesToQuery: [{ name: 'fetchA' }, { name: 'fetchB' }],
    fetcherAttempted: { fetchA: true, fetchB: true },
    fetcherHasAnyBucket: function() { return true; },
    assembleResults: function() { return assembled; },
    resultsSatisfied: function() { return false; },
    distinctRecordSourcesInAssembly: function(out) {
      var s = {};
      out.forEach(function(w) { s[w.source] = true; });
      return Object.keys(s).length;
    },
    minDistinctSourcesForGrid: function() { return 6; },
    bulkPastSaturationWall: function() { return false; },
    ensureBulkSaturationClock: function() {},
    LR_CAP: 10000,
    fetchN: 24,
    CONCURRENCY: 4,
    shouldAbortTasks: function() { return false; },
    makeTask: function() { return function() { calls++; return Promise.resolve(); }; },
    sampler: {
      randTerm: function() { return 't'; },
      bulkFillTermPick: function() { return 't'; },
    },
    emitPartialIfBetter: function() {},
    setRelaxMultiFill: function() {},
    setMandatoryStragglerStats: function() {},
    riskPolicy: { closeEnoughRatio: 0.93 },
    setEndgameExitReason: function(r) { exitReason = r; },
    allowMoreApiWork: function() { return true; },
  });
  assert.strictEqual(exitReason, 'closeEnough');
  assert.ok(calls > 0, 'bulk closeEnough should be reached after a rescue wave adds pressure');
});

test('runMandatoryStragglerWaves: rotates deterministically through all themes before repeating', async () => {
  var scheduled = [];
  var count = 48;
  var len = 0;
  await runMandatoryStragglerWaves({
    singleArchive: false,
    bulkRecallMode: false,
    keys: ['a','b','c','d','e','f','g','h'],
    count: count,
    wallBudget: { lateSaturationPhase: false, allowWorkAbsoluteEnd: Date.now() + 999999, uxHardEnd: Date.now() + 999999 },
    pool: { markAssemblyCacheDirty: function() {} },
    searchT0: Date.now() - 10000,
    sourcesToQuery: [{ name: 'fetchA' }],
    fetcherAttempted: { fetchA: true },
    fetcherHasAnyBucket: function() { return true; },
    assembleResults: function() { return new Array(len); },
    resultsSatisfied: function() { return false; },
    distinctRecordSourcesInAssembly: function() { return 1; },
    minDistinctSourcesForGrid: function() { return 1; },
    bulkPastSaturationWall: function() { return false; },
    ensureBulkSaturationClock: function() {},
    LR_CAP: 10000,
    fetchN: 24,
    CONCURRENCY: 4,
    shouldAbortTasks: function() { return false; },
    makeTask: function(fn, k) {
      return function() {
        scheduled.push(k);
        len = Math.min(count - 1, len + 1);
        return Promise.resolve();
      };
    },
    sampler: {
      randTerm: function(k) { return k; },
      bulkFillTermPick: function(k) { return k; },
      broadFallbackTerm: function() { return 'broad'; },
    },
    emitPartialIfBetter: function() {},
    setRelaxMultiFill: function() {},
    setMandatoryStragglerStats: function() {},
    setEndgameExitReason: function() {},
    allowMoreApiWork: function() { return true; },
  });
  assert.deepStrictEqual(scheduled.slice(0, 8), ['a','b','c','d','e','f','g','h']);
});

test('runMandatoryStragglerWaves: completes max waves when assembly stays short of count', async () => {
  var stats = null;
  var ran = await runMandatoryStragglerWaves({
    singleArchive: false,
    bulkRecallMode: false,
    keys: ['a','b'],
    count: 48,
    wallBudget: { lateSaturationPhase: false, allowWorkAbsoluteEnd: Date.now() + 999999, uxHardEnd: Date.now() - 1 },
    pool: { markAssemblyCacheDirty: function() {} },
    searchT0: Date.now() - 60000,
    sourcesToQuery: [{ name: 'fetchA' }],
    fetcherAttempted: { fetchA: true },
    fetcherHasAnyBucket: function() { return false; },
    assembleResults: function() { return new Array(39); },
    resultsSatisfied: function() { return false; },
    distinctRecordSourcesInAssembly: function() { return 1; },
    minDistinctSourcesForGrid: function() { return 2; },
    bulkPastSaturationWall: function() { return false; },
    ensureBulkSaturationClock: function() {},
    LR_CAP: 10000,
    fetchN: 24,
    CONCURRENCY: 4,
    shouldAbortTasks: function() { return false; },
    makeTask: function() { return function() { throw new Error('should not schedule task'); }; },
    sampler: {
      randTerm: function() { return 't'; },
      bulkFillTermPick: function() { return 't'; },
      broadFallbackTerm: function() { return 'broad'; },
    },
    emitPartialIfBetter: function() {},
    setRelaxMultiFill: function() {},
    setMandatoryStragglerStats: function(run, cap) { stats = { run: run, cap: cap }; },
    setEndgameExitReason: function() {},
    allowMoreApiWork: function() { return true; },
  });
  assert.strictEqual(ran, 14);
  assert.deepStrictEqual(stats, { run: 14, cap: 14 });
});

test('runMandatoryStragglerWaves: schedules tasks across waves when assembly stays short of count', async () => {
  var calls = 0;
  var len = 1;
  var ran = await runMandatoryStragglerWaves({
    singleArchive: false,
    bulkRecallMode: false,
    keys: ['a','b','c'],
    count: 48,
    wallBudget: { lateSaturationPhase: false, allowWorkAbsoluteEnd: Date.now() + 999999, uxHardEnd: Date.now() - 1 },
    pool: { markAssemblyCacheDirty: function() {} },
    searchT0: Date.now() - 60000,
    sourcesToQuery: [{ name: 'fetchA' }, { name: 'fetchB' }],
    fetcherAttempted: { fetchA: true, fetchB: true },
    fetcherHasAnyBucket: function() { return false; },
    assembleResults: function() { return new Array(len); },
    resultsSatisfied: function() { return false; },
    distinctRecordSourcesInAssembly: function() { return 1; },
    minDistinctSourcesForGrid: function() { return 2; },
    bulkPastSaturationWall: function() { return false; },
    ensureBulkSaturationClock: function() {},
    LR_CAP: 10000,
    fetchN: 24,
    CONCURRENCY: 4,
    shouldAbortTasks: function() { return false; },
    makeTask: function() {
      return function() { calls++; len = 2; return Promise.resolve(); };
    },
    sampler: {
      randTerm: function() { return 't'; },
      bulkFillTermPick: function() { return 't'; },
      broadFallbackTerm: function() { return 'broad'; },
    },
    emitPartialIfBetter: function() {},
    setRelaxMultiFill: function() {},
    setMandatoryStragglerStats: function() {},
    setEndgameExitReason: function() {},
    allowMoreApiWork: function() { return true; },
  });
  assert.strictEqual(ran, 14);
  assert.ok(calls > 0);
});
