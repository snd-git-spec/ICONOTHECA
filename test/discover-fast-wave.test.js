'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const { buildSearchConfig } = require('../src/search/search-config');
const {
  discoverFastWaveFetchers,
  DISCOVER_FAST_WAVE_MS,
  DISCOVER_FAST_FETCH_N,
} = require('../src/search/phases/discover-fast-wave');

describe('discover fast wave', () => {
  it('discoverFastWaveFetchers returns 8+ backends including Wiki and Europeana', () => {
    var fns = discoverFastWaveFetchers(2);
    assert.ok(fns.length >= 8);
    var names = fns.map(function(fn) {
      return fn && fn.name ? fn.name : '';
    });
    assert.ok(names.indexOf('fetchWikimedia') >= 0);
    assert.ok(names.indexOf('fetchEuropeana') >= 0);
  });

  it('single-theme fast wave includes Flickr Commons', () => {
    var names = discoverFastWaveFetchers(1).map(function(fn) {
      return fn && fn.name ? fn.name : '';
    });
    assert.ok(names.indexOf('fetchFlickrCommons') >= 0);
  });

  it('uses mosaic-aligned timeout and fetch page size constants', () => {
    assert.strictEqual(DISCOVER_FAST_WAVE_MS, 3600);
    assert.strictEqual(DISCOVER_FAST_FETCH_N, 16);
  });

  it('risk policy: bootstrap enabled for 2 themes × all archives', () => {
    var cfg = buildSearchConfig({
      keys: ['byzantine', 'gothic'],
      count: 24,
      sourcesToQuery: new Array(24).fill(null),
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.fewThemes, true);
    assert.strictEqual(cfg.riskPolicy.discoverFastWaveEnabled, true);
    assert.strictEqual(cfg.riskPolicy.bootstrapEnabled, true);
  });

  it('risk policy: discoverFastWave disabled for single archive', () => {
    var cfg = buildSearchConfig({
      keys: ['byzantine'],
      count: 24,
      sourcesToQuery: [{ name: 'fetchMet' }],
      srcRaw: 'met',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.singleArchive, true);
    assert.strictEqual(cfg.riskPolicy.discoverFastWaveEnabled, false);
  });
});
