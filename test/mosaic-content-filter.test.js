'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  mosaicTermLooksMapHeavy,
  mosaicRowLikelyMap,
  mosaicThemeAllowsMaps,
  mosaicFilterBatchRows,
} = require('../src/mosaic-content-filter');

describe('mosaic-content-filter', () => {
  it('mosaicTermLooksMapHeavy rejects cartographic template terms', () => {
    assert.strictEqual(mosaicTermLooksMapHeavy('cartographic sheet alchemy'), true);
    assert.strictEqual(mosaicTermLooksMapHeavy('map ornament bon'), true);
    assert.strictEqual(mosaicTermLooksMapHeavy('baroque portrait painting'), false);
  });

  it('mosaicRowLikelyMap rejects map titles for non-map themes', () => {
    var row = { title: 'Historical map of London', description: '', _theme: 'alchemy' };
    assert.strictEqual(mosaicRowLikelyMap(row, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap(row, 'maps'), false);
  });

  it('mosaicRowLikelyMap catches French and German map titles', () => {
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Carte de Paris', description: '' }, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Karte von Bayern', description: '' }, 'alchemy'), true);
  });

  it('mosaicFilterBatchRows strips map rows for non-map themes', () => {
    var rows = [
      { title: 'Portrait of a scholar', description: '' },
      { title: 'Nautical chart of the Mediterranean', description: '' },
    ];
    var filtered = mosaicFilterBatchRows(rows, 'alchemy');
    assert.strictEqual(filtered.length, 1);
    assert.strictEqual(filtered[0].title, 'Portrait of a scholar');
  });

  it('mosaicThemeAllowsMaps only for map-oriented themes', () => {
    assert.strictEqual(mosaicThemeAllowsMaps('maps'), true);
    assert.strictEqual(mosaicThemeAllowsMaps('cosmological_diagrams'), true);
    assert.strictEqual(mosaicThemeAllowsMaps('alchemy'), false);
  });

  it('mosaicRowLikelyMap catches standalone chart titles', () => {
    assert.strictEqual(mosaicRowLikelyMap({ title: 'A Chart of the Atlantic Ocean', description: '' }, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Star Chart of the Northern Hemisphere', description: '' }, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Portrait of a Scholar', description: '' }, 'alchemy'), false);
  });

  it('mosaicRowLikelyMap catches plan-of titles', () => {
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Plan of London 1666', description: '' }, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Plan of the City of Amsterdam', description: '' }, 'alchemy'), true);
  });

  it('mosaicRowLikelyMap catches Latin cartographic titles', () => {
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Typus Orbis Terrarum', description: '' }, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Mappemonde historique', description: '' }, 'alchemy'), true);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Cosmographia universalis', description: '' }, 'alchemy'), true);
  });

  it('mosaicRowLikelyMap allows chart titles for map theme', () => {
    assert.strictEqual(mosaicRowLikelyMap({ title: 'A Chart of the Atlantic Ocean', description: '' }, 'maps'), false);
  });

  it('mosaicRowLikelyMap does not false-positive on standalone "chart" without "of"', () => {
    // Birth chart, pie chart, wall chart, flow chart should not be flagged
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Birth Chart Reading', description: '' }, 'alchemy'), false);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Wall Chart Decorative', description: '' }, 'alchemy'), false);
    assert.strictEqual(mosaicRowLikelyMap({ title: 'Pie Chart Analysis', description: '' }, 'alchemy'), false);
  });

  it('mosaicTermLooksMapHeavy does not reject "chart" without "of"', () => {
    assert.strictEqual(mosaicTermLooksMapHeavy('birth chart illustration'), false);
    assert.strictEqual(mosaicTermLooksMapHeavy('chart of the seas'), true);
  });
});
