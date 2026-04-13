'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { effectiveQueryTerm, fnv1a32, recallCandidatesForTheme } = require('../src/search/terms/fetcher-term-jitter');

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

test('effectiveQueryTerm museum fetchers: stable but not always identical to base (recall spread)', () => {
  var t0 = effectiveQueryTerm('hermetic', 'crystal ball', 'fetchMet', 7);
  assert.strictEqual(effectiveQueryTerm('hermetic', 'crystal ball', 'fetchMet', 7), t0);
  var met = effectiveQueryTerm('hermetic', 'crystal ball', 'fetchMet', 7);
  var cle = effectiveQueryTerm('hermetic', 'crystal ball', 'fetchCleveland', 7);
  assert.ok(typeof met === 'string' && met.length > 0);
  assert.ok(typeof cle === 'string' && cle.length > 0);
  assert.notStrictEqual(met, cle, 'Met vs Cleveland should usually differ');
});

test('effectiveQueryTerm museum: niche merged phrase is replaced by recall-list pick', () => {
  var q = effectiveQueryTerm('astrology', 'astrology medical scroll painting', 'fetchMet', 99);
  assert.notStrictEqual(q.toLowerCase(), 'astrology medical scroll painting');
  assert.ok(q.length <= 52);
});

test('effectiveQueryTerm sectionQuick uses recall list for Wikimedia (not raw bulk when merged pool tiny)', () => {
  var longNiche =
    'oto metalwork object black pullet aesthetic experience transformative encounter nonsense';
  var q = effectiveQueryTerm('theosophy', longNiche, 'fetchWikimedia', 11, { sectionQuick: true });
  assert.ok(String(q).length <= 52);
  assert.notStrictEqual(String(q).toLowerCase(), longNiche.toLowerCase());
});

test('effectiveQueryTerm ultraFocus forces anchor recall for wide backends (not 82% niche passthrough)', () => {
  var qEu = effectiveQueryTerm('astrology', 'karka cancer india', 'fetchEuropeana', 2, { ultraFocus: true });
  assert.notStrictEqual(String(qEu).toLowerCase(), 'karka cancer india');
  var qIa = effectiveQueryTerm('astrology', 'karka cancer india', 'fetchInternetArchive', 2, { ultraFocus: true });
  assert.notStrictEqual(String(qIa).toLowerCase(), 'karka cancer india');
  var qWiki = effectiveQueryTerm('astrology', 'karka cancer india', 'fetchWikimedia', 2, { ultraFocus: true });
  assert.notStrictEqual(String(qWiki).toLowerCase(), 'karka cancer india');
});

test('recallCandidatesForTheme unions anchors with short expanded terms (ultraFocus depth)', () => {
  var c = recallCandidatesForTheme('astrology');
  assert.ok(Array.isArray(c) && c.length >= 24, 'astrology should expose many short recall lines');
  assert.ok(c.length <= 96);
  var uniq = {};
  for (var i = 0; i < c.length; i++) {
    assert.ok(String(c[i]).length <= 52);
    uniq[String(c[i]).toLowerCase()] = true;
  }
  assert.strictEqual(Object.keys(uniq).length, c.length);
});
