'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildSearchConfig } = require('../src/search/search-config');
const { getThemeBand, getGridBand, applyDiscoverProfile } = require('../src/search/orchestration/discover-profile');

function mockSources(n) {
  var s = [];
  for (var i = 0; i < n; i++) {
    s.push({ name: 'fetchMock' + i });
  }
  return s;
}

describe('discover profile bands', function() {
  it('getThemeBand maps N to A–E', function() {
    assert.equal(getThemeBand(1, false), 'A');
    assert.equal(getThemeBand(2, false), 'B');
    assert.equal(getThemeBand(5, false), 'C');
    assert.equal(getThemeBand(24, false), 'D');
    assert.equal(getThemeBand(60, false), 'E');
    assert.equal(getThemeBand(1, true), 'SA');
  });

  it('getGridBand maps count to G1–G3', function() {
    assert.equal(getGridBand(24), 'G1');
    assert.equal(getGridBand(48), 'G3');
    assert.equal(getGridBand(36), 'G2');
  });

  it('band A G1: wall >= 52s, low liftoff, bootstrap on, suppress index clamp', function() {
    var cfg = buildSearchConfig({
      keys: ['witchcraft'],
      count: 24,
      sourcesToQuery: mockSources(20),
      srcRaw: 'all',
      totalArchiveCount: 24,
      continuation: false,
    });
    assert.equal(cfg.discoverProfile.themeBand, 'A');
    assert.equal(cfg.discoverProfile.gridBand, 'G1');
    assert.ok(cfg.uxSearchWallMs >= 52000);
    assert.equal(cfg.riskPolicy.bootstrapEnabled, true);
    assert.ok(cfg.discoverProfile.poolLiftoffThreshold <= 6);
    assert.equal(cfg.discoverProfile.suppressIndexUltraFocusClamp, true);
    assert.ok(cfg.P1_ROUNDS >= 3);
    assert.ok(cfg.P1_PASS_CAP >= 11000);
  });

  it('band C G1: wall capped at 88s', function() {
    var cfg = buildSearchConfig({
      keys: ['a', 'b', 'c'],
      count: 24,
      sourcesToQuery: mockSources(20),
      srcRaw: 'all',
      totalArchiveCount: 24,
      continuation: false,
    });
    assert.equal(cfg.discoverProfile.themeBand, 'C');
    assert.ok(cfg.uxSearchWallMs <= 88000);
    assert.equal(cfg.riskPolicy.discoverFastWaveEnabled, true);
  });

  it('continuation band A: strict bootstrap off, P1 depth moderated', function() {
    var cfg = buildSearchConfig({
      keys: ['divination'],
      count: 48,
      sourcesToQuery: mockSources(20),
      srcRaw: 'all',
      totalArchiveCount: 24,
      continuation: true,
    });
    assert.equal(cfg.discoverProfile.gridBand, 'G3');
    assert.equal(cfg.riskPolicy.discoverFastWaveEnabled, false);
    assert.equal(cfg.riskPolicy.bootstrapEnabled, false);
    assert.ok(cfg.P1_ROUNDS >= 4);
  });

  it('applyDiscoverProfile mutates draft cfg', function() {
    var draft = { uxSearchWallMs: 28000, P1_ROUNDS: 2, P1_TERMS_PER_ROUND: 2, P1_PASS_CAP: 5000, P1_CAP: 5000, LR_ROUNDS_USE: 2, wikiTimedQueryCap: 10000 };
    var p = applyDiscoverProfile(draft, { N: 1, count: 24, singleArchive: false, continuation: false });
    assert.equal(p.themeBand, 'A');
    assert.ok(draft.uxSearchWallMs >= 52000);
  });
});
