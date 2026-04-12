'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { buildSearchConfig } = require('../src/search/search-config');
const { getDryCaps } = require('../src/search/orchestration/search-policy');

test('risk policy: section quick uses tight dry tier and phase plan', () => {
  var cfg = buildSearchConfig({
    keys: Array.from({ length: 17 }, function(_, i) { return 't' + i; }),
    count: 48,
    sourcesToQuery: new Array(24).fill(null),
    srcRaw: 'all',
    totalArchiveCount: 24,
  });
  assert.strictEqual(cfg.riskPolicy.profile, 'section_quick');
  assert.strictEqual(cfg.riskPolicy.dryTier, 'section_tight');
  assert.strictEqual(cfg.riskPolicy.bootstrapEnabled, true);
  assert.strictEqual(cfg.riskPolicy.preP1VocabEnabled, false);
  assert.strictEqual(cfg.riskPolicy.labelSweepEnabled, true);
});

test('risk policy: bulk recall allows close-enough accept and deeper phase set', () => {
  var cfg = buildSearchConfig({
    keys: Array.from({ length: 60 }, function(_, i) { return 't' + i; }),
    count: 48,
    sourcesToQuery: new Array(24).fill(null),
    srcRaw: 'all',
    totalArchiveCount: 24,
  });
  assert.strictEqual(cfg.riskPolicy.profile, 'bulk_recall');
  assert.strictEqual(cfg.riskPolicy.closeEnoughRatio, 0.96);
  assert.strictEqual(cfg.riskPolicy.postP2BulkEnabled, true);
  assert.strictEqual(cfg.riskPolicy.postLRDeepEnabled, true);
});

test('risk policy: single theme ultra enables bootstrap when multi-archive', () => {
  var cfg = buildSearchConfig({
    keys: ['astrology'],
    count: 12,
    sourcesToQuery: new Array(24).fill(null),
    srcRaw: 'all',
    totalArchiveCount: 24,
  });
  assert.strictEqual(cfg.ultraFocus, true);
  assert.strictEqual(cfg.riskPolicy.bootstrapEnabled, true);
});

test('risk policy dry caps map by tier', () => {
  var bulkCaps = getDryCaps({ dryTier: 'bulk' }, 'fetchMet');
  var sectionCaps = getDryCaps({ dryTier: 'section_tight' }, 'fetchMet');
  assert.strictEqual(bulkCaps.selected, 2);
  assert.strictEqual(sectionCaps.selected, 4);
});
