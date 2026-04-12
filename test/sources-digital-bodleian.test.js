'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  upgradeIiifImageApiUrl,
  buildIiifThumbnailUrl,
  BODLEIAN_MIN_DISPLAY_W,
} = require('../src/sources/digital-bodleian/client');

describe('digital-bodleian client', () => {
  it('upgradeIiifImageApiUrl bumps undersized width-only IIIF size', () => {
    var u =
      'https://iiif.bodleian.ox.ac.uk/iiif/image/foo/full/256,/0/default.jpg';
    var out = upgradeIiifImageApiUrl(u, 1200);
    assert.ok(out.includes('/full/1200,/'), out);
  });

  it('upgradeIiifImageApiUrl bumps w,h presets below min', () => {
    var u =
      'https://iiif.bodleian.ox.ac.uk/iiif/image/foo/full/400,600/0/default.jpg';
    var out = upgradeIiifImageApiUrl(u, 1200);
    assert.ok(out.includes('/full/1200,/'), out);
  });

  it('buildIiifThumbnailUrl uses BODLEIAN_MIN_DISPLAY_W by default', () => {
    var b = buildIiifThumbnailUrl('https://iiif.bodleian.ox.ac.uk/iiif/image/x');
    assert.ok(b.includes('/full/' + BODLEIAN_MIN_DISPLAY_W + ',/'), b);
  });
});
