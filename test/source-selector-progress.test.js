'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { mergedSourceCountsForProgress } = require('../src/search/orchestration/source-selector');

test('mergedSourceCountsForProgress aggregates by record source (one Wikimedia line)', () => {
  var fetchWikimedia = { name: 'fetchWikimedia' };
  var fetchWikimediaCategory = { name: 'fetchWikimediaCategory' };
  var buckets = {
    'Wikimedia Commons': [{ _fetcherName: 'fetchWikimedia' }, { _fetcherName: 'fetchWikimediaCategory' }],
    Europeana: [{}],
  };
  var merged = mergedSourceCountsForProgress(buckets, [fetchWikimedia, fetchWikimediaCategory], {});
  assert.strictEqual(merged['Wikimedia Commons'], 2);
  assert.strictEqual(merged.Europeana, 1);
});

test('mergedSourceCountsForProgress merges Wikimedia / Wikimedia Cat. alias bucket keys', () => {
  var fetchWikimedia = { name: 'fetchWikimedia' };
  var buckets = {
    Wikimedia: [ {} ],
    'Wikimedia Cat.': [ {}, {} ],
    Europeana: [ {} ],
  };
  var merged = mergedSourceCountsForProgress(buckets, [fetchWikimedia], {});
  assert.strictEqual(merged['Wikimedia Commons'], 3);
  assert.strictEqual(merged.Europeana, 1);
});
