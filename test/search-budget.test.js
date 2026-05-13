'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { SearchBudget } = require('../src/search/orchestration/budget');

test('N=1 multi-archive: hard segment stays short (single-theme, all archives)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 1, count: 48 });
  var t0 = b.t0();
  var ms = b.hardUntil - t0;
  assert.ok(ms >= 38000 && ms <= 42000, 'expect ~40s hard segment for single-theme all-archives count=48, got ' + ms);
});

test('N=3 multi-archive: keeps shorter default hard segment', () => {
  var b = new SearchBudget({ singleArchive: false, N: 3, count: 48 });
  var t0 = b.t0();
  assert.ok(b.hardUntil - t0 <= 90000);
});

test('bulk saturation constants are exposed on SearchBudget', () => {
  assert.strictEqual(SearchBudget.BULK_SATURATION_SOFT_MS, 75000);
  assert.strictEqual(SearchBudget.BULK_SATURATION_ABSOLUTE_MS, 150000);
});

test('completion fuse: late end follows early + late tail', () => {
  var b = new SearchBudget({ singleArchive: false, N: 12, count: 48 });
  assert.strictEqual(b.completionFuseLateEnd - b.completionFuseEarlyEnd, b.lateCompletionFuseMs);
  assert.strictEqual(b.lateCompletionFuseMs, 90000, '9–56 themes: short late tail so saturation cannot stack 10+ min');
});

test('section-sized multi-archive: early fuse capped (~3min) not 20min', () => {
  var b = new SearchBudget({ singleArchive: false, N: 30, count: 48 });
  assert.ok(b.earlyFuseMs <= 200000, 'expect capped early fuse, got ' + b.earlyFuseMs);
  assert.strictEqual(b.lateCompletionFuseMs, 90000);
});

test('bulk catalog N=60: early fuse still gets per-theme extension', () => {
  var b = new SearchBudget({ singleArchive: false, N: 60, count: 48 });
  assert.ok(b.earlyFuseMs >= 1200000, 'bulk should keep long fuse floor + extension');
  assert.strictEqual(b.lateCompletionFuseMs, 120000, 'bulk late tail capped — no 10min option');
});

test('allowWorkAbsoluteEnd is 4h wall from t0', () => {
  var b = new SearchBudget({ singleArchive: true, N: 1, count: 24 });
  assert.strictEqual(b.allowWorkAbsoluteEnd - b.t0(), 14400000);
});

test('uxWallMs sets uxHardEnd and clamps completion fuses', () => {
  var b = new SearchBudget({ singleArchive: false, N: 30, count: 48, uxWallMs: 120000 });
  assert.strictEqual(b.uxHardEnd - b.t0(), 120000);
  assert.ok(b.completionFuseEarlyEnd <= b.uxHardEnd);
  assert.ok(b.completionFuseLateEnd <= b.uxHardEnd);
});

test('stretchCompletionFuseFromNow clamps to uxHardEnd', () => {
  var b = new SearchBudget({ singleArchive: false, N: 12, count: 48, uxWallMs: 90000 });
  b.stretchCompletionFuseFromNow(600000, 600000);
  assert.ok(b.completionFuseEarlyEnd <= b.uxHardEnd);
  assert.ok(b.completionFuseLateEnd <= b.uxHardEnd);
});

test('allowMoreApiWork returns false after ux wall (stoppedAtUxWall)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 12, count: 48, uxWallMs: 60000 });
  b._uxHardEnd = Date.now() - 50;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 5, len: 5, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
    sectionQuick: true,
    wideMultiTightOrchestration: true,
  });
  assert.strictEqual(ok, false);
  assert.strictEqual(b.stoppedAtUxWall, true);
});

test('stretchCompletionFuseFromNow never shrinks fuse ends', () => {
  var b = new SearchBudget({ singleArchive: false, N: 10, count: 48 });
  var eEarly = b.completionFuseEarlyEnd;
  var eLate = b.completionFuseLateEnd;
  b.stretchCompletionFuseFromNow(420000, 540000);
  assert.ok(b.completionFuseEarlyEnd >= eEarly);
  assert.ok(b.completionFuseLateEnd >= eLate);
});

test('single-archive completion fuse is short (no 10-minute Openverse tail)', () => {
  var b = new SearchBudget({ singleArchive: true, N: 1, count: 48 });
  assert.ok(b.earlyFuseMs >= 85000 && b.earlyFuseMs <= 95000, 'N=1 single expects ~90s early fuse');
  assert.ok(b.lateCompletionFuseMs <= 120000, 'late tail capped for single-archive');
});

test('stretchCompletionFuseFromNow does not extend single-archive (post-cat no-op)', () => {
  var b = new SearchBudget({ singleArchive: true, N: 1, count: 48 });
  var eEarly = b.completionFuseEarlyEnd;
  var eLate = b.completionFuseLateEnd;
  b.stretchCompletionFuseFromNow(900000, 1200000);
  assert.strictEqual(b.completionFuseEarlyEnd, eEarly);
  assert.strictEqual(b.completionFuseLateEnd, eLate);
});

test('N=1 all-archives: completion fuse is minutes not tens of minutes (regression vs 579s tail)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 1, count: 48 });
  assert.ok(b.earlyFuseMs >= 45000 && b.earlyFuseMs <= 50000);
  assert.ok(b.lateCompletionFuseMs >= 48000 && b.lateCompletionFuseMs <= 52000);
  var span = b.completionFuseLateEnd - b.t0();
  assert.ok(span >= 93000 && span <= 103000, 'early+late ~100s without UX clamp, got ' + span);
});

test('stretchCompletionFuseFromNow caps N=2 multi-archive (all museums selected)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 2, count: 48 });
  b._completionFuseEarlyEnd = Date.now() - 5000;
  b.stretchCompletionFuseFromNow(900000, 1200000);
  var earlyDelta = b.completionFuseEarlyEnd - Date.now();
  assert.ok(earlyDelta >= 40000 && earlyDelta <= 52000, 'stretch early uses 45s cap for N<=3, got ' + earlyDelta);
});

test('allowMoreApiWork: N=2 multi stops at fuse (no 300k bump loop)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 2, count: 48 });
  b._completionFuseEarlyEnd = Date.now() - 1000;
  b._completionFuseLateEnd = Date.now() - 500;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 80, len: 20, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
  });
  assert.strictEqual(ok, false);
  assert.strictEqual(b.stoppedAtFuse, true);
});

test('allowMoreApiWork returns false when absolute wall hit', () => {
  var b = new SearchBudget({ singleArchive: false, N: 2, count: 48 });
  b._allowWorkAbsoluteEnd = Date.now() - 1;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 0, len: 0, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
  });
  assert.strictEqual(ok, false);
  assert.strictEqual(b.stoppedAtFuse, true);
});

test('allowMoreApiWork stops after diversity chase cap when pool full but not satisfied', () => {
  var b = new SearchBudget({ singleArchive: false, N: 12, count: 120 });
  var past = Date.now() - SearchBudget.DIVERSITY_CHASE_MAX_MS - 1000;
  b._diversityChaseSince = past;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 120,
    peekAssemblyState: function() { return { tb: 200, len: 120, sat: false }; },
    assembleResults: function() { return new Array(120); },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
  });
  assert.strictEqual(ok, false);
  assert.strictEqual(b.stoppedAtDiversityChase, true);
});

test('allowMoreApiWork stops on stagnation when pool rows stay below count with no growth', () => {
  var b = new SearchBudget({ singleArchive: false, N: 12, count: 48 });
  // tb=12 vs count=48 → critical stagnation tier (6s min + 8s no-growth)
  b._searchT0 = Date.now() - SearchBudget.STAGNATION_MIN_ELAPSED_MS_CRITICAL - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 500;
  b._lastPoolGrowthAt = Date.now() - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 400;
  b._lastTbSeen = 12;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 12, len: 8, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
  });
  assert.strictEqual(ok, false);
  assert.strictEqual(b.stoppedAtStagnation, true);
});

test('allowMoreApiWork stops on ultra-thin stagnation tier', () => {
  var b = new SearchBudget({ singleArchive: false, N: 7, count: 48 });
  b._searchT0 = Date.now() - SearchBudget.STAGNATION_MIN_ELAPSED_MS_ULTRA - SearchBudget.STAGNATION_NO_GROWTH_MS_ULTRA - 400;
  b._lastPoolGrowthAt = Date.now() - SearchBudget.STAGNATION_NO_GROWTH_MS_ULTRA - 300;
  b._lastTbSeen = 6;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 6, len: 4, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
  });
  assert.strictEqual(ok, false);
  assert.strictEqual(b.stoppedAtStagnation, true);
});

test('allowMoreApiWork does not stop on thin-pool stagnation when wideMultiTightOrchestration', () => {
  var b = new SearchBudget({ singleArchive: false, N: 7, count: 48 });
  b._searchT0 = Date.now() - SearchBudget.STAGNATION_MIN_ELAPSED_MS_CRITICAL - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 500;
  b._lastPoolGrowthAt = Date.now() - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 400;
  b._lastTbSeen = 12;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 12, len: 8, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
    wideMultiTightOrchestration: true,
  });
  assert.strictEqual(ok, true);
  assert.strictEqual(b.stoppedAtStagnation, false);
});

test('allowMoreApiWork: wideMultiTight + tb=0 still defers stagnation past 20s (no zero-pool early kill)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 5, count: 24, uxWallMs: 100000 });
  b._searchT0 = Date.now() - 25000;
  b._lastPoolGrowthAt = b._searchT0;
  b._lastTbSeen = 0;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 24,
    peekAssemblyState: function() { return { tb: 0, len: 0, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
    wideMultiTightOrchestration: true,
  });
  assert.strictEqual(ok, true);
  assert.strictEqual(b.stoppedAtStagnation, false);
});

test('allowMoreApiWork: sectionQuick does not stop on stagnation before all sources get first attempt', () => {
  var b = new SearchBudget({ singleArchive: false, N: 17, count: 48 });
  b._searchT0 = Date.now() - SearchBudget.STAGNATION_MIN_ELAPSED_MS_CRITICAL - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 500;
  b._lastPoolGrowthAt = Date.now() - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 400;
  b._lastTbSeen = 20;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 20, len: 20, sat: false }; },
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return false; },
    markAssemblyCacheDirty: function() {},
    wideMultiTightOrchestration: true,
    sectionQuick: true,
  });
  assert.strictEqual(ok, true);
  assert.strictEqual(b.stoppedAtStagnation, false);
});

test('shouldAbortTasks: sectionQuick does not abort on stagnation before all sources get first attempt', () => {
  var b = new SearchBudget({ singleArchive: false, N: 17, count: 48 });
  b._searchT0 = Date.now() - SearchBudget.STAGNATION_MIN_ELAPSED_MS_CRITICAL - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 500;
  b._lastPoolGrowthAt = Date.now() - SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL - 400;
  b._lastTbSeen = 20;
  var ab = b.shouldAbortTasks({
    singleArchive: false,
    bulkRecallMode: false,
    peekAssemblyState: function() { return { tb: 20, len: 20, sat: false }; },
    totalBuckets: function() { return 20; },
    count: 48,
    allSourcesHaveHadAttempt: function() { return false; },
    sectionQuick: true,
    wideMultiTightOrchestration: true,
  });
  assert.strictEqual(ab, false);
});

test('allowMoreApiWork: sectionQuick does not stop API at ~85% assembled — keep filling to count', () => {
  var b = new SearchBudget({ singleArchive: false, N: 17, count: 48 });
  b._searchT0 = Date.now() - 43000;
  var peek = function() { return { tb: 60, len: 41, sat: false }; };
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: peek,
    assembleResults: function() { return []; },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
    wideMultiTightOrchestration: true,
    sectionQuick: true,
  });
  assert.strictEqual(ok, true);
});

test('shouldAbortTasks: sectionQuick sparse grid does not abort just because len is below count', () => {
  var b = new SearchBudget({ singleArchive: false, N: 17, count: 48 });
  b._searchT0 = Date.now() - 43000;
  var peek = function() { return { tb: 60, len: 41, sat: false }; };
  var ab = b.shouldAbortTasks({
    singleArchive: false,
    bulkRecallMode: false,
    peekAssemblyState: peek,
    totalBuckets: function() { return 60; },
    count: 48,
    allSourcesHaveHadAttempt: function() { return true; },
    sectionQuick: true,
    wideMultiTightOrchestration: true,
  });
  assert.strictEqual(ab, false);
});

test('allowMoreApiWork: sectionQuick past fuse keeps scheduling while grid sparse (wide bump until UX)', () => {
  var b = new SearchBudget({ singleArchive: false, N: 17, count: 48, uxWallMs: 300000 });
  b._completionFuseEarlyEnd = Date.now() - 2000;
  b._completionFuseLateEnd = Date.now() - 1000;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 31, len: 9, sat: false }; },
    assembleResults: function() { return new Array(9); },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
    wideMultiTightOrchestration: true,
    sectionQuick: true,
  });
  assert.strictEqual(ok, true);
  assert.strictEqual(b.stoppedAtFuse, false);
});

test('allowMoreApiWork: sectionQuick good-enough stop when satisfied + deep pool', () => {
  var b = new SearchBudget({ singleArchive: false, N: 40, count: 48 });
  b._searchT0 = Date.now() - 60000;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: false,
    count: 48,
    peekAssemblyState: function() { return { tb: 120, len: 48, sat: true }; },
    assembleResults: function() { return new Array(48); },
    resultsSatisfied: function() { return true; },
    allSourcesHaveHadAttempt: function() { return false; },
    markAssemblyCacheDirty: function() {},
    wideMultiTightOrchestration: true,
  });
  assert.strictEqual(ok, false);
});

test('allowMoreApiWork: bulk good-enough stop when satisfied + very deep pool', () => {
  var b = new SearchBudget({ singleArchive: false, N: 120, count: 48 });
  b._searchT0 = Date.now() - 80000;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: true,
    count: 48,
    peekAssemblyState: function() { return { tb: 220, len: 48, sat: true }; },
    assembleResults: function() { return new Array(48); },
    resultsSatisfied: function() { return true; },
    allSourcesHaveHadAttempt: function() { return false; },
    markAssemblyCacheDirty: function() {},
  });
  assert.strictEqual(ok, false);
});

test('allowMoreApiWork: bulk close-enough stop may end unsatisfied late run', () => {
  var b = new SearchBudget({ singleArchive: false, N: 120, count: 48, riskProfile: 'bulk_recall' });
  b._searchT0 = Date.now() - 80000;
  var ok = b.allowMoreApiWork({
    relaxMultiFill: false,
    desperateMode: false,
    singleArchive: false,
    bulkRecallMode: true,
    count: 48,
    peekAssemblyState: function() { return { tb: 80, len: 47, sat: false }; },
    assembleResults: function() { return new Array(47); },
    resultsSatisfied: function() { return false; },
    allSourcesHaveHadAttempt: function() { return true; },
    markAssemblyCacheDirty: function() {},
    riskPolicy: { closeEnoughRatio: 0.96 },
  });
  assert.strictEqual(ok, false);
});
