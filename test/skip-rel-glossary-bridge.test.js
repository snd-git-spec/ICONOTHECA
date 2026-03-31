'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { skipRelGlossaryBridgeRescue } = require('../src/search/relevance');

test('glossary bridge: query and row both hit MUST (no shared raw tokens)', function() {
  var ok = skipRelGlossaryBridgeRescue(
    'mesopotamian',
    'gilgamesh epic cylinder seal akkadian period narrative',
    'bitumen seal with contest scene, akkadian period, metropolitan museum',
    'Bitumen seal with contest scene, Akkadian period, Metropolitan Museum'
  );
  assert.strictEqual(ok, true);
});

test('glossary bridge: rejects when row has no MUST or anchor signal', function() {
  var ok = skipRelGlossaryBridgeRescue(
    'mesopotamian',
    'gilgamesh epic cylinder seal akkadian period narrative',
    'modern studio photograph of a coffee cup',
    'Modern studio photograph of a coffee cup'
  );
  assert.strictEqual(ok, false);
});

test('glossary bridge: anchor-only row requires MUST in query (not anchor-only query)', function() {
  var ok = skipRelGlossaryBridgeRescue(
    'astrology',
    'wheel diagram study',
    'printed diagram with concentric rings and symbols',
    'Printed diagram with concentric rings and symbols'
  );
  assert.strictEqual(ok, false);
});

test('glossary bridge: astrology query with MUST + anchor-only blob', function() {
  var ok = skipRelGlossaryBridgeRescue(
    'astrology',
    'natal horoscope chart ink manuscript leaf',
    'paper leaf, celestial diagram and houses of the heavens',
    'Paper leaf, celestial diagram and houses of the heavens'
  );
  assert.strictEqual(ok, true);
});
