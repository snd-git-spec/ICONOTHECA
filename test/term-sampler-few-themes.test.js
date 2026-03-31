'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { TermSampler } = require('../src/search/terms/sampler');
const { expandedAnchorsForTheme } = require('../src/config/theme-term-pool');

function idShuffle(arr) {
  return arr;
}

test('fewThemesMultiSystematic: systematic list init + bulkTermPick mixes nextBulk and randTerm', () => {
  var keys = ['hermetic', 'alchemy'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({
    bulkRecallMode: false,
    singleArchive: false,
    microFocus: false,
    fewThemesMultiSystematic: true,
  });
  s.initBulkSystematicTerms(keys);
  s._bulkSysIdx.hermetic = 0;
  s._bulkSysIdx.alchemy = 0;
  var seen = {};
  for (var i = 0; i < 20; i++) {
    var t = s.bulkTermPick('hermetic', 0, i);
    seen[t] = (seen[t] || 0) + 1;
  }
  assert.ok(Object.keys(seen).length >= 2, 'expects multiple distinct terms over picks');
});

test('fewThemesMultiSystematic: first picks prefer direct parent terms and broad fallback', () => {
  var keys = ['latin_american_folk_magic'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({
    bulkRecallMode: false,
    singleArchive: false,
    microFocus: false,
    fewThemesMultiSystematic: true,
  });
  s.initBulkSystematicTerms(keys);
  s._directSysOrder.latin_american_folk_magic = ['curanderismo altar', 'mexican ex-voto milagro'];
  s._directSysIdx.latin_american_folk_magic = 0;
  var first = s.bulkTermPick('latin_american_folk_magic', 0, 0);
  var second = s.bulkTermPick('latin_american_folk_magic', 0, 1);
  assert.strictEqual(first, 'curanderismo altar');
  assert.ok(typeof second === 'string' && second.length > 0);
  assert.ok(expandedAnchorsForTheme('latin_american_folk_magic').includes(second));
});

test('fewThemesMultiSystematic: early fill rounds use broad fallbacks before tail terms', () => {
  var keys = ['north_american_folk_magic'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({
    bulkRecallMode: false,
    singleArchive: false,
    microFocus: false,
    fewThemesMultiSystematic: true,
  });
  s.initBulkSystematicTerms(keys);
  var t = s.bulkFillTermPick('north_american_folk_magic', 0);
  var anch = expandedAnchorsForTheme('north_american_folk_magic');
  assert.ok(anch.indexOf(t) !== -1, 'expected an anchor-style broad fallback');
});

test('large term pool: anchors stay at front; cursor starts in anchor prefix', () => {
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
  s.setRuntimeFlags({ bulkRecallMode: false, singleArchive: false, microFocus: true, fewThemesMultiSystematic: true });
  s.initBulkSystematicTerms(keys);
  s.randomizeBulkCursors();
  var anch = expandedAnchorsForTheme('sacred_geometry');
  var ord = s._bulkSysOrder.sacred_geometry;
  assert.ok(ord && ord.length >= 100, 'sacred_geometry should have a large merged pool');
  assert.equal(s._bulkSysPinnedLen.sacred_geometry, anch.length, 'pin length matches anchor count');
  assert.deepStrictEqual(ord.slice(0, anch.length), anch, 'anchor block is prefix, not shuffled into tail');
  assert.ok(s._bulkSysIdx.sacred_geometry < anch.length, 'randomizeBulkCursors keeps start inside anchor prefix');
});

test('sectionQuickSystematic: large term pool only pins a short anchor lead and may start beyond it', () => {
  function shuf(a) {
    return a.reverse();
  }
  var keys = ['sacred_geometry'];
  var s = new TermSampler({ shuffle: shuf, keys: keys });
  s.reset();
  s.setRuntimeFlags({ bulkRecallMode: false, singleArchive: false, microFocus: false, sectionQuickSystematic: true });
  s.initBulkSystematicTerms(keys);
  var anch = expandedAnchorsForTheme('sacred_geometry');
  var ord = s._bulkSysOrder.sacred_geometry;
  assert.ok(ord && ord.length >= 100, 'sacred_geometry should have a large merged pool');
  assert.strictEqual(s._bulkSysPinnedLen.sacred_geometry, Math.min(anch.length, 3));
  assert.deepStrictEqual(ord.slice(0, s._bulkSysPinnedLen.sacred_geometry), anch.slice(0, s._bulkSysPinnedLen.sacred_geometry));
  s.randomizeBulkCursors();
  assert.ok(s._bulkSysIdx.sacred_geometry < ord.length, 'cursor stays in bounds');
});

test('bulkRecallMode still uses systematic majority when not singleArchive', () => {
  var keys = ['hermetic'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({
    bulkRecallMode: true,
    singleArchive: false,
    microFocus: false,
    fewThemesMultiSystematic: false,
  });
  s.initBulkSystematicTerms(keys);
  var a = s.bulkTermPick('hermetic', 0, 0);
  var b = s.bulkTermPick('hermetic', 0, 1);
  assert.ok(typeof a === 'string' && a.length > 0);
  assert.ok(typeof b === 'string' && b.length > 0);
});

test('sectionQuickSystematic prefers systematic-first picks for section-wide runs', () => {
  var keys = ['hermetic'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({
    bulkRecallMode: false,
    singleArchive: false,
    microFocus: false,
    fewThemesMultiSystematic: false,
    sectionQuickSystematic: true,
  });
  s.initBulkSystematicTerms(keys);
  s._bulkSysIdx.hermetic = 0;
  var first = s.bulkTermPick('hermetic', 0, 0);
  var second = s.bulkTermPick('hermetic', 0, 1);
  assert.strictEqual(first, s._bulkSysOrder.hermetic[0]);
  assert.ok(typeof second === 'string' && second.length > 0);
});

test('microFocus multi-archive prefers direct terms and broad fallbacks before random tail terms', () => {
  var keys = ['daguerreotype'];
  var s = new TermSampler({ shuffle: idShuffle, keys: keys });
  s.reset();
  s.setRuntimeFlags({
    bulkRecallMode: false,
    singleArchive: false,
    microFocus: true,
    fewThemesMultiSystematic: false,
    sectionQuickSystematic: false,
  });
  s.initBulkSystematicTerms(keys);
  s._directSysOrder.daguerreotype = ['daguerreotype portrait', 'calotype negative'];
  s._directSysIdx.daguerreotype = 0;
  var first = s.bulkTermPick('daguerreotype', 0, 0);
  var second = s.bulkTermPick('daguerreotype', 0, 1);
  var fill = s.bulkFillTermPick('daguerreotype', 0);
  assert.strictEqual(first, 'daguerreotype portrait');
  assert.ok(typeof second === 'string' && second.length > 0);
  assert.ok(expandedAnchorsForTheme('daguerreotype').includes(second));
  assert.ok(expandedAnchorsForTheme('daguerreotype').includes(fill));
});

test('broadFallbackTerm prefers anchors, else theme label', () => {
  var s = new TermSampler({ shuffle: idShuffle, keys: ['alchemy'] });
  s.reset();
  var t = s.broadFallbackTerm('alchemy');
  assert.ok(typeof t === 'string' && t.length > 0);
  // If there are anchors, it should return one of them.
  var anch = expandedAnchorsForTheme('alchemy');
  if (anch && anch.length) {
    assert.ok(anch.indexOf(t) !== -1);
  }
  assert.strictEqual(s.broadFallbackTerm('some_theme_key'), 'some theme key');
});
