'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { TermSampler } = require('../src/search/terms/sampler');
const { expandedAnchorsForTheme, expandedTermsForTheme } = require('../src/config/theme-term-pool');

function idShuffle(arr) {
  return arr;
}

test('bulkTermPick walks shuffled merged pool with variety', () => {
  var keys = ['hermetic', 'alchemy'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.initBulkSystematicTerms(keys);
  s._bulkSysIdx.hermetic = 0;
  s._bulkSysIdx.alchemy = 0;
  var seen = {};
  for (var i = 0; i < 24; i++) {
    var t = s.bulkTermPick('hermetic', 1 + (i % 3), i);
    seen[t] = (seen[t] || 0) + 1;
  }
  assert.ok(Object.keys(seen).length >= 3, 'expects multiple distinct terms over picks');
});

test('bulkTermPick without jitter uses next sequential term in pool', () => {
  var keys = ['hermetic'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.initBulkSystematicTerms(keys);
  s._bulkSysIdx.hermetic = 0;
  var ord = s._bulkSysOrder.hermetic;
  var first = s.bulkTermPick('hermetic', 1, 0);
  var h = ((1 * 17 + 0 * 31 + 0 * 11) >>> 0) % 100;
  assert.ok(h >= 6, 'fixture expects no jitter branch');
  assert.strictEqual(first, ord[0]);
  var second = s.bulkTermPick('hermetic', 1, 1);
  assert.strictEqual(second, ord[1]);
});

test('large term pool: no anchor pinning; full list shuffled when shuffle is non-trivial', () => {
  function shuf(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }
  var keys = ['sacred_geometry'];
  var s = new TermSampler({ shuffle: shuf, keys: keys });
  s.reset();
  s.initBulkSystematicTerms(keys);
  s.randomizeBulkCursors();
  var ord = s._bulkSysOrder.sacred_geometry;
  assert.ok(ord && ord.length >= 100, 'sacred_geometry should have a large merged pool');
  assert.strictEqual(s._bulkSysPinnedLen.sacred_geometry, 0);
  assert.ok(s._bulkSysIdx.sacred_geometry >= 0 && s._bulkSysIdx.sacred_geometry < ord.length);
});

test('nextBulkSystematicTerm wraps and reshuffles after one full pass', () => {
  var keys = ['alchemy'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.initBulkSystematicTerms(keys);
  var ord = s._bulkSysOrder.alchemy.slice();
  var n = ord.length;
  s._bulkSysIdx.alchemy = 0;
  for (var i = 0; i < n; i++) s.nextBulkSystematicTerm('alchemy');
  assert.strictEqual(s._bulkSysIdx.alchemy, n);
  s.nextBulkSystematicTerm('alchemy');
  assert.strictEqual(s._bulkSysIdx.alchemy, 1);
  assert.deepStrictEqual(s._bulkSysOrder.alchemy, ord);
});

test('single-archive style flags still get systematic bulkTermPick after init', () => {
  var keys = ['hermetic'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({ bulkRecallMode: false, singleArchive: true, microFocus: true });
  s.initBulkSystematicTerms(keys);
  s._bulkSysIdx.hermetic = 0;
  var a = s.bulkTermPick('hermetic', 1, 0);
  var b = s.bulkTermPick('hermetic', 1, 1);
  assert.ok(typeof a === 'string' && a.length > 0);
  assert.ok(typeof b === 'string' && b.length > 0);
  assert.strictEqual(a, s._bulkSysOrder.hermetic[0]);
  assert.strictEqual(b, s._bulkSysOrder.hermetic[1]);
});

test('randTerm returns non-empty strings from vocabulary when bulk order exists', () => {
  var keys = ['alchemy'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.initBulkSystematicTerms(keys);
  s._bulkSysIdx.alchemy = 0;
  var pool = new Set(s._bulkSysOrder.alchemy);
  var inOrder = 0;
  for (var j = 0; j < 60; j++) {
    var t = s.randTerm('alchemy');
    assert.ok(typeof t === 'string' && t.length > 0);
    if (pool.has(t)) inOrder++;
  }
  assert.ok(inOrder >= 40, 'most draws should come from the shuffled systematic pool');
});

test('broadFallbackTerm prefers anchors, else theme label', () => {
  var s = new TermSampler({ shuffle: idShuffle, keys: ['alchemy'] });
  s.reset();
  var t = s.broadFallbackTerm('alchemy');
  assert.ok(typeof t === 'string' && t.length > 0);
  var anch = expandedAnchorsForTheme('alchemy');
  if (anch && anch.length) {
    assert.ok(anch.indexOf(t) !== -1);
  }
  assert.strictEqual(s.broadFallbackTerm('some_theme_key'), 'some theme key');
});

test('merged expanded pool drives systematic order (anchors + terms deduped)', () => {
  var keys = ['ancient_egypt'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.initBulkSystematicTerms(keys);
  var ord = s._bulkSysOrder.ancient_egypt;
  var exp = expandedTermsForTheme('ancient_egypt');
  var anch = expandedAnchorsForTheme('ancient_egypt');
  assert.ok(ord.length > 10);
  var union = new Set();
  exp.forEach(function(t) { union.add(String(t).toLowerCase()); });
  anch.forEach(function(t) { union.add(String(t).toLowerCase()); });
  ord.forEach(function(term) {
    assert.ok(union.has(String(term).toLowerCase()), 'term should come from merged anchors or expanded list');
  });
});
