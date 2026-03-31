'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { effectiveQueryTerm, fnv1a32 } = require('../src/search/terms/fetcher-term-jitter');

test('fnv1a32 is deterministic', () => {
  assert.strictEqual(fnv1a32('a'), fnv1a32('a'));
  assert.notStrictEqual(fnv1a32('a'), fnv1a32('b'));
});

test('effectiveQueryTerm stable for same inputs', () => {
  var t1 = effectiveQueryTerm('hermetic', 'crystal ball', 'fetchMet', 42);
  var t2 = effectiveQueryTerm('hermetic', 'crystal ball', 'fetchMet', 42);
  assert.strictEqual(t1, t2);
  assert.ok(typeof t1 === 'string' && t1.length > 0);
});

test('effectiveQueryTerm sometimes differs by fetcher name across salts', () => {
  var pairDiff = false;
  for (var salt = 0; salt < 200; salt++) {
    var a = effectiveQueryTerm('alchemy', 'philosopher stone', 'fetchMet', salt);
    var b = effectiveQueryTerm('alchemy', 'philosopher stone', 'fetchNGA', salt);
    if (a !== b) {
      pairDiff = true;
      break;
    }
  }
  assert.ok(pairDiff, 'some salts should pick different pool offsets per fetcher');
});

test('effectiveQueryTerm may differ across runSalt values for wide-text backends', () => {
  var outs = {};
  for (var s = 0; s < 80; s++) {
    outs[effectiveQueryTerm('hermetic', 'crystal ball', 'fetchNGA', s)] = true;
  }
  assert.ok(Object.keys(outs).length >= 2, 'salt should vary some query strings');
});

test('effectiveQueryTerm keeps museum-family fetchers on base term', () => {
  for (var s = 0; s < 80; s++) {
    assert.strictEqual(effectiveQueryTerm('hermetic', 'crystal ball', 'fetchMet', s), 'crystal ball');
    assert.strictEqual(effectiveQueryTerm('alchemy', 'philosopher stone', 'fetchCleveland', s), 'philosopher stone');
  }
});
