'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  witchcraftNoiseReject,
  divinationNoiseReject,
} = require('../src/search/relevance/noise-guards');
const { passesMultiArchiveRelevance } = require('../src/search/pool/bucket-pool');

describe('discover relevance tuning (export 58 false positives)', function() {
  it('witchcraftNoiseReject drops surname and place collisions', function() {
    assert.equal(witchcraftNoiseReject('Gen. John S. Witcher'), true);
    assert.equal(witchcraftNoiseReject('Lady Astor (LOC)'), true);
    assert.equal(witchcraftNoiseReject('Witch Rocks on Echo Canyon'), true);
    assert.equal(witchcraftNoiseReject('Hans Baldung grien witch woodcut'), false);
  });

  it('divinationNoiseReject drops naval fleet and bare Hat', function() {
    var naval = 'Silver Jubilee Fleet Review Hr.Ms. Tromp HMS Fife destroyer';
    assert.equal(divinationNoiseReject(naval), true);
    assert.equal(divinationNoiseReject('Hat'), true);
    assert.equal(divinationNoiseReject('Temple of Palmistry chiromancy'), false);
  });

  it('zeroPool bypass still requires MUST_MATCH for witchcraft', function() {
    var w = { title: 'Lady Astor (LOC)', description: '', artist: 'Library of Congress', source: 'Flickr Commons' };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'witchcraft', 'witch trial illustrated', true, false, rf), false);
  });

  it('zeroPool bypass still requires MUST_MATCH for divination', function() {
    var w = { title: 'Hat', description: 'fashion', artist: 'Unknown', source: 'Europeana' };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'divination', 'tarot deck', true, false, rf), false);
  });

  it('apocalypse bypass accepts Dürer Babylon vocabulary', function() {
    var w = {
      title: 'Den babylonske skøge',
      description: 'whore of babylon',
      artist: 'Albrecht Dürer',
      source: 'SMK',
    };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'apocalypse', 'four horsemen', true, false, rf), true);
  });
});
