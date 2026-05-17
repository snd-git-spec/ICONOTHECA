'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  mosaicRowLikelyTextPage,
  mosaicTermLooksDocumentary,
  mosaicBatchBroadArtTerm,
  mosaicBatchTermForTheme,
  mosaicBatchTermForSlot,
  mosaicBatchSingleRandomTerm,
  mosaicThemeDeckPop,
  mosaicThemeDeckRefill,
  mosaicThemeSessionTake,
  mosaicThemeSessionTakeUnlocked,
  mosaicThemeSessionStatus,
  mosaicMaxTilesPerTheme,
  mosaicDistinctThemeCount,
  MOSAIC_THEME_COUNT,
  MOSAIC_BROAD_VISUAL_TERMS,
  MOSAIC_BROAD_DOCUMENTARY_TERMS,
} = require('../src/slideshow-random');

describe('slideshow-random mosaic helpers', () => {
  it('mosaicRowLikelyTextPage detects folio / manuscript titles', () => {
    assert.strictEqual(
      mosaicRowLikelyTextPage({ title: 'Illuminated manuscript folio 12r', description: '' }),
      true
    );
    assert.strictEqual(
      mosaicRowLikelyTextPage({ title: 'Portrait of a nobleman', description: 'oil on canvas' }),
      false
    );
  });

  it('mosaicTermLooksDocumentary flags manuscript-like query strings', () => {
    assert.strictEqual(mosaicTermLooksDocumentary('Jewish illuminated manuscript'), true);
    assert.strictEqual(mosaicTermLooksDocumentary('baroque landscape painting'), false);
  });

  it('mosaicBatchBroadArtTerm prefers visual vocabulary over many draws', () => {
    var used = Object.create(null);
    var visualHits = 0;
    var i;
    var q;
    for (i = 0; i < 40; i++) {
      q = mosaicBatchBroadArtTerm(used);
      if (MOSAIC_BROAD_VISUAL_TERMS.indexOf(q) >= 0) visualHits++;
    }
    assert.ok(visualHits >= 28, 'expected mostly visual broad terms, got ' + visualHits);
    assert.ok(MOSAIC_BROAD_DOCUMENTARY_TERMS.length >= 1);
  });

  it('mosaicBatchBroadArtTerm visualOnly never picks documentary broad terms', () => {
    var used = Object.create(null);
    var i;
    var q;
    for (i = 0; i < 50; i++) {
      q = mosaicBatchBroadArtTerm(used, true);
      assert.ok(MOSAIC_BROAD_DOCUMENTARY_TERMS.indexOf(q) < 0, 'documentary term on visualOnly: ' + q);
      assert.ok(!mosaicTermLooksDocumentary(q), 'documentary-like term: ' + q);
    }
  });

  it('mosaicBatchSingleRandomTerm can return non-documentary terms', () => {
    var used = Object.create(null);
    var found = false;
    var i;
    var q;
    for (i = 0; i < 25; i++) {
      q = mosaicBatchSingleRandomTerm(used);
      if (q && !mosaicTermLooksDocumentary(q)) {
        found = true;
        break;
      }
    }
    assert.ok(found, 'expected at least one visual-biased catalog term');
  });

  it('mosaicBatchTermForTheme returns a string and respects usedLower', () => {
    var used = Object.create(null);
    var q = mosaicBatchTermForTheme('byzantine', used);
    assert.ok(typeof q === 'string' && q.length > 0);
    assert.ok(used[q.toLowerCase()]);
    var q2 = mosaicBatchTermForTheme('byzantine', used);
    assert.notStrictEqual(q2.toLowerCase(), q.toLowerCase());
  });

  it('mosaicBatchTermForTheme visualOnly avoids documentary strings', () => {
    var used = Object.create(null);
    var i;
    var q;
    for (i = 0; i < 30; i++) {
      q = mosaicBatchTermForTheme('illuminated_manuscript', used, true);
      assert.ok(typeof q === 'string' && q.length > 0);
      assert.ok(!mosaicTermLooksDocumentary(q), 'expected visual term, got: ' + q);
    }
  });

  it('mosaicThemeDeckPop returns unique keys until refill', () => {
    mosaicThemeDeckRefill();
    var a = mosaicThemeDeckPop(3);
    var b = mosaicThemeDeckPop(3);
    assert.strictEqual(a.length, 3);
    assert.strictEqual(b.length, 3);
    var set = Object.create(null);
    var j;
    for (j = 0; j < a.length; j++) set[a[j]] = true;
    for (j = 0; j < b.length; j++) assert.ok(!set[b[j]], 'deck pop should not repeat within 6 draws');
  });

  it('mosaicMaxTilesPerTheme is stricter during marathon', () => {
    assert.strictEqual(mosaicMaxTilesPerTheme(16, true), 1);
    assert.ok(mosaicMaxTilesPerTheme(16, false) >= 2);
  });

  it('mosaicBatchTermForSlot uses broad visual for manuscript-heavy themes', () => {
    var used = Object.create(null);
    var q = mosaicBatchTermForSlot('illuminated_manuscript', used, true);
    assert.ok(MOSAIC_BROAD_VISUAL_TERMS.indexOf(q) >= 0 || !mosaicTermLooksDocumentary(q));
  });

  it('mosaicThemeSessionTake exhausts and refills lap', () => {
    var sid = 'test-session-' + Date.now();
    var total = MOSAIC_THEME_COUNT;
    var first = mosaicThemeSessionTakeUnlocked(sid, total);
    assert.strictEqual(first.length, total);
    var st = mosaicThemeSessionStatus(sid);
    assert.strictEqual(st.themesRemaining, 0);
    assert.strictEqual(st.lap, 1);
    mosaicThemeSessionTakeUnlocked(sid, 3);
    st = mosaicThemeSessionStatus(sid);
    assert.strictEqual(st.themesRemaining, total - 3);
    assert.strictEqual(st.lap, 2);
  });

  it('mosaicThemeSessionTake returns disjoint keys under concurrent takes', async () => {
    var sid = 'test-concurrent-' + Date.now();
    var batches = await Promise.all([
      mosaicThemeSessionTake(sid, 5),
      mosaicThemeSessionTake(sid, 5),
      mosaicThemeSessionTake(sid, 5),
    ]);
    var flat = batches[0].concat(batches[1], batches[2]);
    assert.strictEqual(flat.length, 15);
    var seen = new Set(flat);
    assert.strictEqual(seen.size, 15);
  });

  it('mosaicDistinctThemeCount counts pool and works', () => {
    var pool = [{ _theme: 'a' }, { _theme: 'b' }, { _theme: 'a' }];
    assert.strictEqual(mosaicDistinctThemeCount(pool, [{ _theme: 'c' }]), 3);
  });
});
