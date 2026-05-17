'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createMakeTask } = require('../src/search/orchestration/task-factory');

test('task-factory: sectionQuick dry streak does not hard-skip fetcher', async () => {
  var after = [];
  var calls = 0;
  var d = {
    fetchN: 12,
    wikiTimedQueryCap: 12000,
    singleArchive: false,
    N: 17,
    bulkRecallMode: false,
    sectionQuick: true,
    ultraFocus: false,
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 1,
    fetcherConsecutiveDryAdds: { fetchFoo: 999 },
    fetcherThemeDryAdds: null,
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function() { calls++; return []; },
    bucketAdd: function() {},
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function(ev) { after.push(ev); },
  };
  function fetchFoo() {}
  var task = createMakeTask(d)(fetchFoo, 't1', 'term', 1000, false, 10);
  await task();
  assert.strictEqual(calls, 1);
  assert.strictEqual(d.fetcherScheduleOmit.fetchFoo, undefined);
  assert.strictEqual(after.length, 1);
  assert.deepStrictEqual(after[0], { fnName: 'fetchFoo', themeKey: 't1', added: 0 });
});

test('task-factory: sectionQuick per-theme dry streak does not hard-skip task', async () => {
  var after = [];
  var calls = 0;
  var themeDry = { 'fetchFoo::t1': 4 };
  var d = {
    fetchN: 12,
    wikiTimedQueryCap: 12000,
    singleArchive: false,
    N: 17,
    bulkRecallMode: false,
    sectionQuick: true,
    ultraFocus: false,
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 1,
    fetcherConsecutiveDryAdds: {},
    fetcherThemeDryAdds: themeDry,
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function() { calls++; return []; },
    bucketAdd: function() {},
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function(ev) { after.push(ev); },
  };
  function fetchFoo() {}
  var task = createMakeTask(d)(fetchFoo, 't1', 'term', 1000, false, 10);
  await task();
  assert.strictEqual(calls, 1);
  assert.strictEqual(d.fetcherScheduleOmit.fetchFoo, undefined);
  assert.strictEqual(after.length, 1);
});

test('task-factory: non-empty result calls afterTask with added', async () => {
  var after = [];
  var buckets = [];
  var tb = 0;
  var d = {
    fetchN: 12,
    wikiTimedQueryCap: 12000,
    singleArchive: false,
    N: 17,
    bulkRecallMode: false,
    sectionQuick: true,
    ultraFocus: false,
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 1,
    fetcherConsecutiveDryAdds: {},
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function() {
      return [{ source: 'X', downloadUrl: 'https://ex.com/1' }];
    },
    bucketAdd: function(w, k, term, skipRel, fn) {
      buckets.push({ w, k, term, skipRel, fnName: fn && fn.name });
      tb++;
    },
    totalBuckets: function() { return tb; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function(ev) { after.push(ev); },
  };
  function fetchFoo() {}
  var task = createMakeTask(d)(fetchFoo, 't1', 'term', 1000, false, 10, true);
  await task();
  assert.strictEqual(buckets.length, 1);
  assert.strictEqual(d.fetcherRowsAccepted.fetchFoo, 1);
  assert.strictEqual(after.length, 1);
  assert.deepStrictEqual(after[0], { fnName: 'fetchFoo', themeKey: 't1', added: 1 });
});

test('task-factory: skipRel still passes apiTerm to bucketAdd (glossary/token rescue)', async () => {
  var captured = [];
  var d = {
    fetchN: 12,
    wikiTimedQueryCap: 12000,
    singleArchive: false,
    N: 12,
    bulkRecallMode: false,
    sectionQuick: false,
    ultraFocus: false,
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 1,
    fetcherConsecutiveDryAdds: {},
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function() {
      return [{ source: 'X', downloadUrl: 'https://ex.com/2' }];
    },
    bucketAdd: function(w, k, term, skipRel) {
      captured.push({ term: term, skipRel: skipRel });
    },
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function() {},
  };
  function fetchFoo() {}
  await createMakeTask(d)(fetchFoo, 't1', 'kushan bodhisattva', 1000, true, 10, true)();
  assert.strictEqual(captured.length, 1);
  assert.strictEqual(captured[0].skipRel, true);
  assert.strictEqual(captured[0].term, 'kushan bodhisattva');
});

test('task-factory: N=1 ultraFocus still applies effectiveQueryTerm (niche term → museum anchor pick)', async () => {
  var seenTerms = [];
  var d = {
    fetchN: 12,
    wikiTimedQueryCap: 12000,
    singleArchive: false,
    N: 1,
    bulkRecallMode: false,
    sectionQuick: false,
    ultraFocus: true,
    riskPolicy: { dryTier: 'balanced' },
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 42,
    fetcherConsecutiveDryAdds: {},
    fetcherThemeDryAdds: {},
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function(_fn, args) {
      seenTerms.push(args[0]);
      return [];
    },
    bucketAdd: function() {},
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function() {},
  };
  function fetchMet() { return Promise.resolve([]); }
  function fetchNGA() { return Promise.resolve([]); }
  await createMakeTask(d)(fetchMet, 'astrology', 'bacstrom zodiac', 1000, true)();
  await createMakeTask(d)(fetchNGA, 'astrology', 'bacstrom zodiac', 1000, true)();
  assert.strictEqual(seenTerms.length, 2);
  assert.notStrictEqual(String(seenTerms[0]).toLowerCase(), 'bacstrom zodiac');
  assert.notStrictEqual(String(seenTerms[1]).toLowerCase(), 'bacstrom zodiac');
  assert.notStrictEqual(seenTerms[0], seenTerms[1], 'fetchers should not all send the same query string');
});

test('task-factory: single-theme ultraFocus hard-skips after per-theme dry cap (6 for non-wiki)', async () => {
  var calls = 0;
  var d = {
    fetchN: 10,
    wikiTimedQueryCap: 100,
    singleArchive: false,
    N: 1,
    bulkRecallMode: false,
    sectionQuick: false,
    ultraFocus: true,
    riskPolicy: { dryTier: 'balanced' },
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 1,
    fetcherConsecutiveDryAdds: {},
    fetcherThemeDryAdds: { 'fetchMet::alchemy': 6 },
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function() { calls++; return []; },
    bucketAdd: function() {},
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function() {},
  };
  function fetchMet() { return Promise.resolve([]); }
  await createMakeTask(d)(fetchMet, 'alchemy', 'term', 50, true)();
  assert.strictEqual(calls, 0, 'should not HTTP once theme dry streak >= cap (single-theme ultra non-wiki cap=6)');
});

test('task-factory: single-theme ultraFocus does NOT skip before reaching dry cap of 6', async () => {
  var calls = 0;
  var d = {
    fetchN: 10,
    wikiTimedQueryCap: 100,
    singleArchive: false,
    N: 1,
    bulkRecallMode: false,
    sectionQuick: false,
    ultraFocus: true,
    riskPolicy: { dryTier: 'balanced' },
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: false },
    runSalt: 1,
    fetcherConsecutiveDryAdds: {},
    fetcherThemeDryAdds: { 'fetchMet::alchemy': 2 },
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: async function() { calls++; return []; },
    bucketAdd: function() {},
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function() {},
  };
  function fetchMet() { return Promise.resolve([]); }
  await createMakeTask(d)(fetchMet, 'alchemy', 'term', 50, true)();
  assert.strictEqual(calls, 1, 'should still HTTP when dry streak is 2 (below new cap of 6)');
});

test('task-factory: lateSaturationPhase still honours tight dry caps (no extra multiplier)', async () => {
  var calls = 0;
  function fakeTimedQuery() { calls++; return Promise.resolve([]); }
  var after = [];
  var d = {
    fetchN: 10,
    wikiTimedQueryCap: 100,
    singleArchive: false,
    N: 12,
    bulkRecallMode: false,
    sectionQuick: true,
    ultraFocus: false,
    getDesperateMode: function() { return false; },
    getRelaxMultiFill: function() { return false; },
    wallBudget: { lateSaturationPhase: true },
    runSalt: 1,
    fetcherConsecutiveDryAdds: { fetchMet: 1 }, // dryCapOther for tightDry is 2
    fetcherScheduleOmit: {},
    markFetcherAttempted: function() {},
    timedQueryInstrumented: fakeTimedQuery,
    bucketAdd: function() {},
    totalBuckets: function() { return 0; },
    emitQueryStart: function() {},
    emitProgress: function() {},
    nextQuerySeq: function() { return 1; },
    fetcherRowsAccepted: {},
    afterTask: function(ev) { after.push(ev); },
  };
  function fetchMet() { return Promise.resolve([]); }

  var makeTask = createMakeTask(d);
  await makeTask(fetchMet, 'alchemy', 'term', 50, true)();

  assert.strictEqual(calls, 1, 'should still execute timedQuery while below dryCap in late saturation');
  assert.ok(after.length >= 1);
});

