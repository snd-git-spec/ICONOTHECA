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
  mosaicThemeSessionAdvance,
  mosaicMaxTilesPerTheme,
  mosaicDistinctThemeCount,
  mosaicWaveShouldAbort,
  mosaicStreamCapForFetcher,
  mosaicFetcherRingSortKey,
  fillWorksFromPool,
  mosaicBatchEarlyReturnOk,
  mosaicSrcShareCap,
  mosaicDiversityTrim,
  mosaicDistinctThemeCountForFetcher,
  mosaicDeepMixCap,
  pickMuseumForSlot,
  pickMuseumRingSliceForSpread,
  mosaicMicroSpreadReady,
  worksDistinctFetcherCount,
  mosaicBatchMinWant,
  mosaicBatchMinSources,
  MOSAIC_THEME_COUNT,
  MOSAIC_ACTIVE_THEME_COUNT,
  MOSAIC_BROAD_VISUAL_TERMS,
  MOSAIC_BROAD_DOCUMENTARY_TERMS,
  mosaicTermLooksMapHeavy,
  mosaicRowLikelyMap,
  mosaicAvoidAdjacentDupes,
  mosaicQueryVariant,
  mosaicFinalizeWorksOrder,
  MOSAIC_THEME_COOLDOWN_PCT,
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

  it('mosaicPickBatchTerm uses theme slot terms for Wikimedia and museums', () => {
    var src = require('../src/sources');
    var used = Object.create(null);
    var q = mosaicPickBatchTerm(src.fetchWikimedia, 'alchemy', used, true);
    assert.ok(typeof q === 'string' && q.length > 0);
    assert.ok(used[q.toLowerCase()]);
    var used2 = Object.create(null);
    var museumQ = mosaicPickBatchTerm(src.fetchCleveland, 'medicine', used2, true);
    assert.ok(typeof museumQ === 'string' && museumQ.length > 0);
    assert.ok(used2[museumQ.toLowerCase()]);
  });

  it('mosaicPickBatchTerm returns a non-map term for Europeana', () => {
    var src = require('../src/sources');
    var { mosaicTermLooksMapHeavy } = require('../src/mosaic-content-filter');
    var used = Object.create(null);
    // Europeana picks broad visual terms 60% of the time and theme terms 40% — both are valid.
    for (var i = 0; i < 20; i++) {
      var q = mosaicPickBatchTerm(src.fetchEuropeana, 'baroque', used, true);
      assert.ok(typeof q === 'string' && q.length > 0, 'term must be a non-empty string');
      assert.ok(!mosaicTermLooksMapHeavy(q), 'term must not be map-heavy, got: ' + q);
    }
  });

  it('pickMuseumRingSliceForSpread excludes Chicago and Met', () => {
    var slice = pickMuseumRingSliceForSpread(6, 1);
    assert.strictEqual(slice.length, 6);
    var i;
    for (i = 0; i < slice.length; i++) {
      assert.ok(slice[i] && slice[i].name);
      assert.notStrictEqual(slice[i].name, 'fetchChicago');
      assert.notStrictEqual(slice[i].name, 'fetchMet');
    }
  });

  it('mosaicMicroSpreadReady stops micro phase when pool is diverse', () => {
    var pool = [
      { _slideshowFetcher: 'fetchWikimedia' },
      { _slideshowFetcher: 'fetchEuropeana' },
      { _slideshowFetcher: 'fetchCleveland' },
    ];
    assert.strictEqual(mosaicMicroSpreadReady(pool, 0, 10), true);
    assert.strictEqual(mosaicMicroSpreadReady(pool.slice(0, 1), 0, 10), false);
    assert.strictEqual(mosaicMicroSpreadReady([], 4, 10), true);
    assert.strictEqual(mosaicMicroSpreadReady([], 2, 10), true);
    assert.strictEqual(mosaicMicroSpreadReady([{ _slideshowFetcher: 'fetchWikimedia' }, { _slideshowFetcher: 'fetchEuropeana' }], 0, 10), true);
  });

  it('mosaicStreamCapForFetcher limits Wiki to 3 on micro batches', () => {
    assert.strictEqual(mosaicStreamCapForFetcher('fetchWikimedia', 10), 3);
    assert.strictEqual(mosaicStreamCapForFetcher('fetchEuropeana', 10), 3);
    assert.ok(mosaicStreamCapForFetcher('fetchWikimedia', 24) > 3);
  });

  it('mosaicDiversityTrim allows deep theme mix from one fetcher', () => {
    var works = [
      { _slideshowFetcher: 'fetchWikimedia', _theme: 'alchemy', downloadUrl: 'https://example.com/a.jpg' },
      { _slideshowFetcher: 'fetchWikimedia', _theme: 'byzantine', downloadUrl: 'https://example.com/b.jpg' },
      { _slideshowFetcher: 'fetchWikimedia', _theme: 'celtic', downloadUrl: 'https://example.com/c.jpg' },
      { _slideshowFetcher: 'fetchWikimedia', _theme: 'maps', downloadUrl: 'https://example.com/d.jpg' },
    ];
    assert.strictEqual(mosaicDistinctThemeCountForFetcher(works, 'fetchWikimedia'), 4);
    var trimmed = mosaicDiversityTrim(works, 10);
    assert.ok(trimmed.length >= 3, 'deep mix keeps multiple themes, got ' + trimmed.length);
    var oneTheme = [
      { _slideshowFetcher: 'fetchCleveland', _theme: 'alchemy', downloadUrl: 'https://example.com/e1.jpg' },
      { _slideshowFetcher: 'fetchCleveland', _theme: 'alchemy', downloadUrl: 'https://example.com/e2.jpg' },
      { _slideshowFetcher: 'fetchCleveland', _theme: 'alchemy', downloadUrl: 'https://example.com/e3.jpg' },
    ];
    var trimmed2 = mosaicDiversityTrim(oneTheme, 3);
    assert.strictEqual(trimmed2.length, 1);
  });

  it('mosaicDeepMixCap scales with want', () => {
    assert.strictEqual(mosaicDeepMixCap(10), 3);
    assert.strictEqual(mosaicDeepMixCap(8), 2);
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

  it('mosaicBatchTermForTheme avoids map-heavy terms when visualOnly', () => {
    var sid = 'map-term-test-' + Date.now();
    var used = Object.create(null);
    var i;
    var q;
    for (i = 0; i < 20; i++) {
      q = mosaicBatchTermForTheme('bon_expanded', used, true, {
        themeSession: sid,
        segmentIdx: i,
        segmentCount: 4,
      });
      assert.ok(typeof q === 'string' && q.length > 0);
      assert.ok(!mosaicTermLooksMapHeavy(q), 'expected non-map term, got: ' + q);
    }
  });

  it('mosaicThemeSessionTake exhausts and refills lap', () => {
    var sid = 'test-session-' + Date.now();
    var total = MOSAIC_ACTIVE_THEME_COUNT;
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
    assert.ok(mosaicStreamCapForFetcher('fetchChicago', 20) < mosaicStreamCapForFetcher('fetchCleveland', 20));
    assert.strictEqual(mosaicStreamCapForFetcher('fetchChicago', 14), 1);
    assert.strictEqual(mosaicStreamCapForFetcher('fetchChicago', 10, Object.create(null)), 0);
    assert.strictEqual(mosaicStreamCapForFetcher('fetchChicago', 10, { fetchWikimedia: 1 }), 1);
    assert.strictEqual(mosaicStreamCapForFetcher('fetchChicago', 24), 2);
  });

  it('mosaicFetcherRingSortKey penalises Chicago/Met for museum ring order', () => {
    assert.ok(mosaicFetcherRingSortKey('fetchChicago') > mosaicFetcherRingSortKey('fetchCleveland'));
    assert.ok(mosaicFetcherRingSortKey('fetchMet') > mosaicFetcherRingSortKey('fetchRijks'));
  });

  it('mosaicBatchEarlyReturnOk requires minimum tiles and distinct fetchers', () => {
    var oneSrc = [
      { _slideshowFetcher: 'fetchChicago', downloadUrl: 'https://example.com/a.jpg' },
      { _slideshowFetcher: 'fetchChicago', downloadUrl: 'https://example.com/b.jpg' },
      { _slideshowFetcher: 'fetchChicago', downloadUrl: 'https://example.com/c.jpg' },
    ];
    assert.strictEqual(mosaicBatchEarlyReturnOk(oneSrc, 14), false);
    assert.strictEqual(worksDistinctFetcherCount(oneSrc), 1);
    var mixed = oneSrc.concat([
      { _slideshowFetcher: 'fetchWikimedia', downloadUrl: 'https://example.com/d.jpg' },
      { _slideshowFetcher: 'fetchEuropeana', downloadUrl: 'https://example.com/e.jpg' },
      { _slideshowFetcher: 'fetchCleveland', downloadUrl: 'https://example.com/f.jpg' },
      { _slideshowFetcher: 'fetchMet', downloadUrl: 'https://example.com/g.jpg' },
    ]);
    assert.strictEqual(mosaicBatchMinWant(14), 5);
    assert.strictEqual(mosaicBatchMinSources(14), 3);
    assert.strictEqual(mosaicBatchEarlyReturnOk(mixed, 14), true);
  });

  it('fillWorksFromPool caps single-fetcher pool below share limit', () => {
    var pool = [];
    var i;
    for (i = 0; i < 20; i++) {
      pool.push({
        title: 'Work ' + i,
        description: 'oil',
        downloadUrl: 'https://example.com/chicago/' + i + '.jpg',
        _slideshowFetcher: 'fetchChicago',
        _theme: 'mesoamerican',
      });
    }
    var seenFp = Object.create(null);
    var works = fillWorksFromPool(pool, 14, new Set(), seenFp, false, false);
    assert.ok(works.length <= 1, 'expected at most 1 Chicago row for want=14, got ' + works.length);
    assert.ok(works.length >= 1);
  });

  it('fillWorksFromPool stratifies distinct fetchers when pool is mixed', () => {
    var fetchers = ['fetchCleveland', 'fetchRijks', 'fetchHarvard', 'fetchSmithsonian', 'fetchWikimedia'];
    var themes = ['byzantine', 'alchemy', 'korean', 'maps', 'celtic'];
    var pool = [];
    var j;
    var fi;
    for (fi = 0; fi < fetchers.length; fi++) {
      for (j = 0; j < 4; j++) {
        pool.push({
          title: fetchers[fi] + ' ' + j,
          downloadUrl: 'https://example.com/' + fetchers[fi] + '/' + j + '.jpg',
          _slideshowFetcher: fetchers[fi],
          _theme: themes[fi],
        });
      }
    }
    var works = fillWorksFromPool(pool, 10, new Set(), Object.create(null), false, false);
    assert.ok(worksDistinctFetcherCount(works) >= 4);
    assert.strictEqual(works.length, 10);
  });

  it('mosaicDiversityTrim keeps at most one Chicago when sources are thin', () => {
    var works = [
      { _slideshowFetcher: 'fetchChicago', downloadUrl: 'https://example.com/a.jpg' },
      { _slideshowFetcher: 'fetchChicago', downloadUrl: 'https://example.com/b.jpg' },
      { _slideshowFetcher: 'fetchChicago', downloadUrl: 'https://example.com/c.jpg' },
    ];
    var trimmed = mosaicDiversityTrim(works, 3);
    assert.strictEqual(trimmed.length, 1);
    assert.strictEqual(trimmed[0]._slideshowFetcher, 'fetchChicago');
  });

  it('pickMuseumForSlot returns distinct museums for slots 0 and 1', () => {
    var a = pickMuseumForSlot(0);
    var b = pickMuseumForSlot(1);
    assert.ok(a && a.name);
    assert.ok(b && b.name);
    assert.notStrictEqual(a.name, b.name);
  });

  it('mosaicAvoidAdjacentDupes breaks adjacent same fetcher', () => {
    var works = [
      { _slideshowFetcher: 'fetchCleveland', _theme: 'alchemy' },
      { _slideshowFetcher: 'fetchCleveland', _theme: 'alchemy' },
      { _slideshowFetcher: 'fetchWikimedia', _theme: 'byzantine' },
    ];
    var out = mosaicAvoidAdjacentDupes(works);
    assert.notStrictEqual(out[0]._slideshowFetcher, out[1]._slideshowFetcher);
  });

  it('mosaicQueryVariant leaves Wiki/Europeana terms unchanged', () => {
    assert.strictEqual(mosaicQueryVariant('astrology', 'fetchWikimedia'), 'astrology');
    assert.strictEqual(mosaicQueryVariant('portrait', 'fetchEuropeana'), 'portrait');
  });

  it('mosaicThemeSessionAdvance moves queue forward', () => {
    var sid = 'adv-test-' + Date.now();
    var before = mosaicThemeSessionStatus(sid);
    mosaicThemeSessionAdvance(sid, 2);
    var after = mosaicThemeSessionStatus(sid);
    assert.strictEqual(after.themesRemaining, before.themesRemaining - 2);
  });

  it('mosaicBatchTermForTheme walks terms systematically per themeSession', () => {
    var sid = 'term-sampler-' + Date.now();
    var used = Object.create(null);
    var seen = Object.create(null);
    var i;
    var q;
    for (i = 0; i < 12; i++) {
      q = mosaicBatchTermForTheme('alchemy', used, false, {
        themeSession: sid,
        segmentIdx: i,
        segmentCount: 4,
      });
      assert.ok(typeof q === 'string' && q.length > 0);
      seen[q.toLowerCase()] = true;
    }
    assert.ok(Object.keys(seen).length >= 4, 'expected diverse terms from systematic walk');
  });

  it('mosaicFinalizeWorksOrder interleaves then avoids adjacent dupes', () => {
    var works = [
      { _slideshowFetcher: 'fetchA', _theme: 'x' },
      { _slideshowFetcher: 'fetchA', _theme: 'x' },
      { _slideshowFetcher: 'fetchB', _theme: 'y' },
      { _slideshowFetcher: 'fetchB', _theme: 'y' },
    ];
    var out = mosaicFinalizeWorksOrder(works);
    assert.ok(out.length === 4);
    var j;
    for (j = 0; j < out.length - 1; j++) {
      var sameSrc = out[j]._slideshowFetcher === out[j + 1]._slideshowFetcher;
      var sameTheme = out[j]._theme && out[j + 1]._theme && out[j]._theme === out[j + 1]._theme;
      assert.ok(!(sameSrc && sameTheme), 'adjacent dup at ' + j);
    }
  });

  it('MOSAIC_THEME_COOLDOWN_PCT is 35', () => {
    assert.strictEqual(MOSAIC_THEME_COOLDOWN_PCT, 35);
  });
});
