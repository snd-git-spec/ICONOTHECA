'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  witchcraftNoiseReject,
  divinationNoiseReject,
  mesoamericanPreColumbianNoiseReject,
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

  it('mesoamericanPreColumbianNoiseReject drops Manesse, keeps Mendoza', function() {
    assert.equal(
      mesoamericanPreColumbianNoiseReject('Codex Manesse Große Heidelberger Liederhandschrift 173v'),
      true
    );
    assert.equal(mesoamericanPreColumbianNoiseReject('Codex Mendoza aztec'), false);
  });

  it('zeroPool bypass rejects Manesse via mesoamerican guard (not MUST_MATCH list)', function() {
    var w = {
      title: 'Codex Manesse (Große Heidelberger Liederhandschrift) – 173v',
      description: '',
      artist: 'Heidelberg University Library',
      source: 'Bibliotheca Palatina Digital',
    };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'maya codex', true, false, rf), false);
  });

  it('skipRelevance codex token does not admit Manesse for mesoamerican', function() {
    var w = {
      title: 'Codex Manesse (Große Heidelberger Liederhandschrift) – 90r',
      description: '',
      artist: 'Heidelberg University Library',
      source: 'Bibliotheca Palatina Digital',
    };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'maya codex', true, false, {}), false);
  });

  it('zeroPool bypass accepts thin museum Mask when Olmec in metadata', function() {
    var w = {
      title: 'Mask',
      description: 'Olmec colossal head style',
      artist: 'Unknown',
      source: 'Cleveland Museum of Art',
    };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'olmec jade mask', true, false, rf), true);
  });

  it('zeroPool bypass rejects Yale Iximaya fantasy lithographs', function() {
    var w = {
      title: 'Iximaya: pagan temple worship of the aztecz',
      description: 'Mayaboons lithograph',
      artist: 'Unknown',
      source: 'Yale University Art Gallery',
    };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'maya codex', true, false, rf), false);
  });

  it('zeroPool bypass rejects bare Mask without Mesoamerican signal', function() {
    var w = {
      title: 'Mask',
      description: 'ceramic',
      artist: 'Unknown',
      source: 'Metropolitan Museum of Art',
    };
    var rf = { zeroPoolRelevanceBypass: true };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'maya codex', true, false, rf), false);
  });

  it('skipRel glossary bridge does not admit Manesse via codex anchor', function() {
    var w = {
      title: 'Codex Manesse (Große Heidelberger Liederhandschrift) – 173v',
      description: '',
      artist: 'Heidelberg University Library',
      source: 'Europeana',
    };
    var rf = { zeroPoolRelevanceBypass: false };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'maya codex illustrated', true, false, rf), false);
  });

  it('common filter rejects Heidelberg cpg848 URLs for mesoamerican', function() {
    var { BucketPool } = require('../src/search/pool/bucket-pool');
    var pool = new BucketPool({
      count: 24,
      bulkRecallMode: false,
      historicalThemes: new Set(),
      getRelaxFlags: function() { return { relaxMultiFill: false, desperateMode: false }; },
    });
    var w = {
      title: 'Folio',
      description: 'manuscript',
      downloadUrl: 'https://digi.ub.uni-heidelberg.de/diglit/cpg848/0001',
      source: 'Europeana',
    };
    assert.equal(pool._commonFilterFailReason(w, 'mesoamerican', { relaxMultiFill: false, desperateMode: false }), 'theme_mesoamerican_heidelbergHost');
  });

  it('common filter rejects Bibliotheca Palatina source label for mesoamerican', function() {
    var { BucketPool } = require('../src/search/pool/bucket-pool');
    var pool = new BucketPool({
      count: 24,
      bulkRecallMode: false,
      historicalThemes: new Set(),
      getRelaxFlags: function() { return { relaxMultiFill: false, desperateMode: false }; },
    });
    var w = {
      title: 'Folio 12',
      description: 'manuscript',
      source: 'Bibliotheca Palatina Digital',
      downloadUrl: 'https://example.com/img.jpg',
    };
    assert.equal(pool._commonFilterFailReason(w, 'mesoamerican', { relaxMultiFill: false, desperateMode: false }), 'theme_mesoamerican_heidelbergSource');
  });

  it('mesoamerican accepts Zapotec urn via skipRelevance when metadata matches', function() {
    var w = {
      title: 'M0012357: Zapotec funerary urn, 7th century',
      description: '',
      artist: 'Unknown',
      source: 'Wellcome Collection',
    };
    assert.equal(passesMultiArchiveRelevance(w, 'mesoamerican', 'zapotec funerary urn', true, false, {}), true);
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
