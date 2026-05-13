'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  tepapaFetcherAllowedForThemeKeys,
  tepapaTierForTheme,
} = require('../src/config/tepapa-theme-entry-points');

test('Te Papa gate: off for European art / expressionism', () => {
  assert.strictEqual(tepapaTierForTheme('expressionism'), 0);
  assert.strictEqual(tepapaFetcherAllowedForThemeKeys(['expressionism']), false);
  assert.strictEqual(tepapaFetcherAllowedForThemeKeys(['expressionism', 'impressionism']), false);
});

test('Te Papa gate: on when any Pacific tier theme present', () => {
  assert.strictEqual(tepapaFetcherAllowedForThemeKeys(['fijian']), true);
  assert.strictEqual(tepapaFetcherAllowedForThemeKeys(['expressionism', 'fijian']), true);
});

test('Te Papa gate: tier-2 curated themes', () => {
  assert.strictEqual(tepapaTierForTheme('documentary_photography'), 2);
  assert.strictEqual(tepapaFetcherAllowedForThemeKeys(['documentary_photography']), true);
});
