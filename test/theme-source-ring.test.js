'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createThemeSourceRing } = require('../src/search/orchestration/source-selector');

function shuffleNoop(arr) {
  return arr;
}

test('createThemeSourceRing: bulk multi-archive returns full rotated ring per theme', () => {
  var f1 = { name: 'fetchA' };
  var f2 = { name: 'fetchB' };
  var sourcesToQuery = [f1, f2];
  var ring = createThemeSourceRing({
    shuffle: shuffleNoop,
    keys: ['alchemy', 'hermetic'],
    sourcesToQuery: sourcesToQuery,
    singleArchive: false,
    bulkRecallMode: true,
    sectionQuick: false,
    microFocus: false,
    srcsPerTheme: 99,
    getBuckets: function() { return {}; },
  });
  var a0 = ring.sourcesForTheme('alchemy');
  var a1 = ring.sourcesForTheme('hermetic');
  assert.strictEqual(a0.length, 2);
  assert.strictEqual(a1.length, 2);
  assert.notDeepStrictEqual(a0, a1);
});

test('reshuffleRotSources keeps pin behavior callable', () => {
  var ring = createThemeSourceRing({
    shuffle: shuffleNoop,
    keys: ['t1'],
    sourcesToQuery: [{ name: 'fetchMet' }],
    singleArchive: true,
    bulkRecallMode: false,
    sectionQuick: false,
    microFocus: false,
    srcsPerTheme: 4,
    getBuckets: function() { return {}; },
  });
  ring.reshuffleRotSources();
  assert.strictEqual(ring.sourcesForTheme('t1').length, 1);
});

test('fetcherHasAnyBucket uses explicit per-fetcher contribution tracking when provided', () => {
  var f1 = { name: 'fetchHarvard' };
  var f2 = { name: 'fetchBSB' };
  var ring = createThemeSourceRing({
    shuffle: shuffleNoop,
    keys: ['t1'],
    sourcesToQuery: [f1, f2],
    singleArchive: false,
    bulkRecallMode: false,
    sectionQuick: true,
    microFocus: false,
    srcsPerTheme: 2,
    getBuckets: function() {
      return { 'German Collections (BSB)': [{ source: 'German Collections (BSB)' }] };
    },
    hasFetcherContribution: function(fn) {
      return !!(fn && fn.name === 'fetchBSB');
    },
  });
  assert.strictEqual(ring.fetcherHasAnyBucket(f1), false);
  assert.strictEqual(ring.fetcherHasAnyBucket(f2), true);
});
