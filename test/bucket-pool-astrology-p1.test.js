'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  BucketPool,
  normalizedSeriesWorkTitle,
  normalizeAggregatorTitleKey,
} = require('../src/search/pool/bucket-pool');

function makePool(opts) {
  opts = opts || {};
  return new BucketPool({
    singleArchive: false,
    count: 9,
    bucketCapPerSource: 99,
    bulkRecallMode: false,
    historicalThemes: new Set(),
    getRelaxFlags: function() {
      return { relaxMultiFill: false, desperateMode: false };
    },
    skipGlobalUrlDedup: true,
    sectionQuick: !!opts.sectionQuick,
    selectedThemeCount: typeof opts.selectedThemeCount === 'number' ? opts.selectedThemeCount : 1,
  });
}

test('multi-archive P1: hyphen splits query tokens for overlap (stipple-engraving)', function() {
  var p = makePool();
  var w = {
    source: 'Test Museum',
    title: 'Star chart',
    description: 'Stipple engraving after John Bevis.',
    artist: '',
    medium: 'stipple engraving',
    downloadUrl: 'https://example.com/a.jpg',
  };
  p.add(w, 'astrology', 'astrology electional stipple-engraving', true);
  assert.strictEqual(p.totalBuckets(), 1);
});

test('multi-archive P1: astrology stem rescue when glossary MUST misses metadata', function() {
  var p = makePool();
  var w = {
    source: 'Test Museum',
    title: 'Printed leaf',
    description: 'Celestial sphere diagram from a printed book.',
    artist: '',
    medium: 'engraving',
    downloadUrl: 'https://example.com/b.jpg',
  };
  p.add(w, 'astrology', 'william lilly horary', true);
  assert.strictEqual(p.totalBuckets(), 1);
});

test('multi-archive P1: stem rescue does not admit empty astro signal in blob', function() {
  var p = makePool();
  var w = {
    source: 'Test Museum',
    title: 'Portrait of a gentleman',
    description: 'Oil on canvas, nineteenth century.',
    artist: '',
    medium: 'oil on canvas',
    downloadUrl: 'https://example.com/c.jpg',
  };
  p.add(w, 'astrology', 'william lilly', true);
  assert.strictEqual(p.totalBuckets(), 0);
});

test('normalizedSeriesWorkTitle collapses folio variants from same manuscript work', function() {
  var a = normalizedSeriesWorkTitle('Folio 269 (recto), from a Gospel Book with Commentaries');
  var b = normalizedSeriesWorkTitle('Folio 75 (recto), from a Gospel Book with Commentaries');
  assert.strictEqual(a, 'a gospel book with commentaries');
  assert.strictEqual(a, b);
});

test('normalizedSeriesWorkTitle keeps distinct manuscript works separate', function() {
  var a = normalizedSeriesWorkTitle('Folio 269 (recto), from a Gospel Book with Commentaries');
  var b = normalizedSeriesWorkTitle('Folio 12 (verso), from a Psalter');
  assert.notStrictEqual(a, b);
});

test('normalizeAggregatorTitleKey merges crop/detail variants', function() {
  var a = normalizeAggregatorTitleKey('Hermetic emblem scroll from Prague (detail)');
  var b = normalizeAggregatorTitleKey('Hermetic emblem scroll from Prague — detail 2');
  assert.strictEqual(a, b);
  assert.ok(a.length >= 12);
});

test('aggregator title dedup rejects second Wikimedia row with same normalized title', function() {
  var p = makePool({ sectionQuick: true, selectedThemeCount: 12 });
  var base = {
    source: 'Wikimedia Commons',
    description: '',
    artist: '',
    medium: '',
  };
  p.add(
    Object.assign({}, base, {
      title: 'Macrocosm diagram from Utriusque cosmi historiae (1)',
      downloadUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg',
    }),
    'alchemy',
    'macrocosm utriusque',
    true
  );
  p.add(
    Object.assign({}, base, {
      title: 'Macrocosm diagram from Utriusque cosmi historiae (2)',
      downloadUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/B.jpg',
    }),
    'alchemy',
    'macrocosm utriusque',
    true
  );
  assert.strictEqual(p.totalBuckets(), 1);
});
