'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  mosaicRowLikelyTextPage,
  mosaicRowLikelyDocumentScan,
  mosaicRowLikelyNonVisual,
  mosaicTitleSeriesKey,
  mergeBatchExcludeWithServerRecent,
  mosaicTermLooksDocumentary,
  mosaicBatchBroadArtTerm,
  mosaicBatchTermForTheme,
  mosaicBatchTermForSlot,
  mosaicPickBatchTerm,
  mosaicBatchRandomSearchString,
  mosaicBatchSingleRandomTerm,
  mosaicThemeDeckPop,
  mosaicThemeDeckRefill,
  mosaicThemeSessionTake,
  mosaicThemeSessionTakeUnlocked,
  mosaicThemeSessionStatus,
  mosaicMaxTilesPerTheme,
  mosaicDistinctThemeCount,
  mosaicWaveShouldAbort,
  mosaicStreamCapForFetcher,
  mosaicFetcherRingSortKey,
  MOSAIC_THEME_COUNT,
  MOSAIC_BROAD_VISUAL_TERMS,
  MOSAIC_BROAD_DOCUMENTARY_TERMS,
} = require('../src/slideshow-random');

describe('slideshow-random mosaic helpers', () => {
  it('mosaicTitleSeriesKey collapses same-event seminar titles', () => {
    var w1 = {
      title: "Arts and Health Witness Seminar: Participants' Statements",
      description: '',
    };
    var w2 = {
      title: 'Arts and Health Witness Seminar, Tuesday 14 June 2016, Programme',
      description: '',
    };
    var k1 = mosaicTitleSeriesKey(w1);
    var k2 = mosaicTitleSeriesKey(w2);
    assert.ok(k1 && k2);
    assert.strictEqual(k1, k2);
    assert.strictEqual(
      mosaicTitleSeriesKey({ title: 'Portrait of a nobleman', description: 'oil' }),
      ''
    );
  });

  it('mergeBatchExcludeWithServerRecent merges client set on fresh (sticky added at runtime)', () => {
    var client = new Set(['client:1']);
    var merged = mergeBatchExcludeWithServerRecent(client, true);
    assert.ok(merged.has('client:1'));
    var nonFresh = mergeBatchExcludeWithServerRecent(client, false);
    assert.ok(nonFresh.has('client:1'));
    assert.ok(nonFresh.size >= merged.size);
  });

  it('mosaicRowLikelyDocumentScan detects Wellcome seminar participant lists', () => {
    assert.strictEqual(
      mosaicRowLikelyDocumentScan({
        title: 'Arts and Health Witness Seminar, Tuesday 14 June 2016, List of participants',
        description: 'Prof Gary Ansdell',
        source: 'Wellcome Collection',
      }),
      true
    );
    assert.strictEqual(
      mosaicRowLikelyDocumentScan({
        title: 'Portrait of a woman',
        description: 'oil on canvas',
        source: 'Metropolitan Museum',
      }),
      false
    );
  });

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

  it('mosaicBatchRandomSearchString marks terms used and returns strings', () => {
    var used = Object.create(null);
    var q = mosaicBatchRandomSearchString(used);
    assert.ok(typeof q === 'string' && q.length > 0);
    assert.ok(used[q.toLowerCase()]);
  });

  it('mosaicPickBatchTerm uses catalog for Wikimedia', () => {
    var s = require('../src/sources');
    var used = Object.create(null);
    var q = mosaicPickBatchTerm(s.fetchWikimedia, 'alchemy', used);
    assert.ok(typeof q === 'string' && q.length > 0);
    assert.ok(used[q.toLowerCase()]);
  });

  it('mosaicPickBatchTerm uses catalog for museums (not theme pool)', () => {
    var s = require('../src/sources');
    var used = Object.create(null);
    var q = mosaicPickBatchTerm(s.fetchChicago, 'medicine', used);
    assert.ok(typeof q === 'string' && q.length > 0);
    assert.ok(used[q.toLowerCase()]);
    var q2 = mosaicPickBatchTerm(s.fetchMet, 'medicine', used);
    assert.ok(typeof q2 === 'string' && q2.length > 0);
    assert.notStrictEqual(q2.toLowerCase(), q.toLowerCase());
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

  it('mosaicWaveShouldAbort uses looser pool and museum gates', () => {
    var pool = [];
    var fetchers = [
      'fetchWikimedia',
      'fetchWikimedia',
      'fetchEuropeana',
      'fetchEuropeana',
      'fetchCleveland',
      'fetchCleveland',
      'fetchWellcome',
      'fetchMet',
    ];
    var i;
    for (i = 0; i < 8; i++) {
      pool.push({ _theme: 't' + i, _slideshowFetcher: fetchers[i] });
    }
    assert.strictEqual(mosaicWaveShouldAbort(pool, 16, 8), true);
    assert.strictEqual(mosaicWaveShouldAbort(pool.slice(0, 3), 16, 8), false);
  });

  it('mosaicDistinctThemeCount counts pool and works', () => {
    var pool = [{ _theme: 'a' }, { _theme: 'b' }, { _theme: 'a' }];
    assert.strictEqual(mosaicDistinctThemeCount(pool, [{ _theme: 'c' }]), 3);
  });

  it('mosaicStreamCapForFetcher limits AIC more than default museums', () => {
    assert.ok(mosaicStreamCapForFetcher('fetchChicago', 12) < mosaicStreamCapForFetcher('fetchCleveland', 12));
    assert.strictEqual(mosaicStreamCapForFetcher('fetchChicago', 12), 2);
  });

  it('mosaicFetcherRingSortKey penalises Chicago/Met for museum ring order', () => {
    assert.ok(mosaicFetcherRingSortKey('fetchChicago') > mosaicFetcherRingSortKey('fetchCleveland'));
    assert.ok(mosaicFetcherRingSortKey('fetchMet') > mosaicFetcherRingSortKey('fetchRijks'));
  });
});
