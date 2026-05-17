'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { buildSearchConfig } = require('../src/search/search-config');

describe('buildSearchConfig', () => {
  it('N=1 all archives: ultraFocus and not singleArchive', () => {
    const sources = new Array(22).fill(null);
    const cfg = buildSearchConfig({
      keys: ['west_african'],
      count: 24,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.N, 1);
    assert.strictEqual(cfg.ultraFocus, true);
    assert.strictEqual(cfg.singleArchive, false);
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 4 && cfg.P1_TERMS_PER_ROUND <= 6, 'single-theme all-archives: band A G1 P1 depth');
    assert.ok(cfg.P1_ROUNDS >= 3 && cfg.P1_ROUNDS <= 5, 'single-theme all-archives: band A G1 P1 rounds');
    assert.ok(cfg.fetchN_P1 >= 150, 'band A: fetchN_P1 not clamped to 96 by N=2 else-branch');
    assert.ok(cfg.LR_ROUNDS_USE >= 3 && cfg.LR_ROUNDS_USE <= 5, 'single-theme all-archives: capped LR waves');
    assert.ok(cfg.CONCURRENCY >= 50 && cfg.CONCURRENCY <= 80, 'single-theme all-archives: high concurrency');
    assert.ok(cfg.wikiTimedQueryCap >= 48000 && cfg.wikiTimedQueryCap <= 95000, '1–2 themes × all archives: wiki cap allows queue drain');
    assert.ok(cfg.uxSearchWallMs >= 52000, 'ultraFocus multi-archive count≤24: band A G1 wall');
    assert.strictEqual(cfg.riskProfile, 'ultra_focus_wide');
    assert.strictEqual(cfg.hardCeilingMs, cfg.uxSearchWallMs);
    assert.strictEqual(cfg.discoverProfile.themeBand, 'A');
    assert.strictEqual(cfg.riskPolicy.bootstrapEnabled, true, 'band A: fast wave then anchor bootstrap when pool short');
    assert.ok(cfg.discoverProfile.poolLiftoffThreshold <= 6);
  });

  it('N=1 count=48 all archives: deep P1 + long wall — not 2×3 term starvation (debug 19)', () => {
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys: ['astrology'],
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.ultraFocus, true);
    assert.strictEqual(cfg.singleArchive, false);
    assert.strictEqual(cfg.wideMultiTightOrchestration, true, 'single-theme all-archives uses producer-focused orchestration');
    assert.ok(cfg.P1_ROUNDS >= 6 && cfg.P1_ROUNDS <= 8, '48-cell single-theme needs many P1 rounds');
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 6 && cfg.P1_TERMS_PER_ROUND <= 8, '48-cell single-theme needs many terms per round');
    assert.ok(cfg.LR_ROUNDS_USE >= 7 && cfg.LR_ROUNDS_USE <= 10);
    assert.strictEqual(cfg.uxSearchWallMs, 120000);
    assert.strictEqual(cfg.hardCeilingMs, 120000);
  });

  it('N=1 count=6 all archives: tiny grid caps pool depth and LR (fast path vs count×120)', () => {
    const sources = new Array(22).fill(null);
    const cfg = buildSearchConfig({
      keys: ['sacred_geometry'],
      count: 6,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.ultraFocus, true);
    assert.ok(cfg.maxTotal <= 200, 'small single-theme grid must not chase count×120 maxTotal');
    assert.ok(cfg.LR_ROUNDS_USE <= 5);
  });

  it('N=1 single archive: singleArchive and ultraFocus', () => {
    const cfg = buildSearchConfig({
      keys: ['alchemy'],
      count: 24,
      sourcesToQuery: [null],
      srcRaw: 'met',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.singleArchive, true);
    assert.strictEqual(cfg.ultraFocus, true);
    assert.strictEqual(cfg.riskProfile, 'single_archive');
  });

  it('bulk mode: N>56 multi-archive (catalog-scale)', () => {
    const keys = Array.from({ length: 60 }, (_, i) => 't' + i);
    const sources = new Array(12).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.bulkRecallMode, true);
    assert.strictEqual(cfg.sectionQuick, false);
    assert.strictEqual(cfg.riskProfile, 'bulk_recall');
    assert.ok(cfg.LR_ROUNDS_USE >= 4 && cfg.LR_ROUNDS_USE <= 8, 'bulk LR capped so huge sections do not explode');
    assert.ok(cfg.maxTotal <= 6000 && cfg.maxTotal >= 600, 'bulk maxTotal capped but enough for grid fill');
    assert.ok(cfg.CONCURRENCY >= 10);
  });

  it('section quick: 9–56 themes use few-themes-style orchestration, not bulkRecallMode', () => {
    const keys = Array.from({ length: 12 }, (_, i) => 't' + i);
    const sources = new Array(12).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.strictEqual(cfg.fewMultiWide, false);
    assert.strictEqual(cfg.wideMultiTightOrchestration, true);
    assert.strictEqual(cfg.bulkRecallMode, false);
    assert.ok(cfg.maxTotal >= 520 && cfg.maxTotal <= 1200, '48-cell section: capped pool target to limit empty-yield churn');
    assert.ok(cfg.fetchN_P1 <= 132, 'section P1 page size bounded for MUST_MATCH passes');
    assert.ok(cfg.P1_ROUNDS >= 3 && cfg.P1_ROUNDS <= 7, 'section: deeper P1 for multi-source mix');
    assert.ok(cfg.LR_ROUNDS_USE >= 3 && cfg.LR_ROUNDS_USE <= 6, 'section quick: enough LR waves for recall without bulk depth');
    assert.ok(cfg.CONCURRENCY >= 28, 'section-wide uses high overlap like few-themes multi, not N>12=16 floor');
    assert.ok(cfg.wikiTimedQueryCap <= 40000, 'section quick: wiki timed cap stays bounded (queue + one slow HTML)');
    assert.ok(
      cfg.P1_PASS_CAP >= 10000 && cfg.P1_PASS_CAP <= 14000,
      'section quick: P1 pass cap allows slow museum chains',
    );
    assert.strictEqual(cfg.SRCS_PER_THEME, 12, 'all selected archives per theme when src=all');
    assert.strictEqual(cfg.riskProfile, 'section_quick');
  });

  it('N=15 count=48 section quick: maxTotal uses 24×+20× floor (not count×40 ~1920)', () => {
    const keys = Array.from({ length: 15 }, (_, i) => 't' + i);
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.ok(cfg.maxTotal >= 600 && cfg.maxTotal <= 1000, '15 themes × 48 cells: capped pool target to limit churn');
  });

  it('N=27 count=48 section quick: maxTotal floor trimmed vs count×42 (faster endgame)', () => {
    const keys = Array.from({ length: 27 }, (_, i) => 't' + i);
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.ok(cfg.maxTotal >= 720 && cfg.maxTotal <= 1200, '20+ themes: capped pool target to limit churn');
  });

  it('N=24 multi-archive matches debug(16)-style picks: section quick, deep pool', () => {
    const keys = Array.from({ length: 24 }, (_, i) => 't' + i);
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.strictEqual(cfg.bulkRecallMode, false);
    assert.ok(cfg.maxTotal >= 700 && cfg.maxTotal <= 1200, 'sectionQuick maxTotal capped but not tiny');
    assert.ok(cfg.P1_PASS_CAP >= 10000 && cfg.P1_PASS_CAP <= 14000);
    assert.ok(cfg.P1_ROUNDS >= 4 && cfg.P1_ROUNDS <= 5, 'N=24 in 9–24 band: same P1 depth as other mid sections');
    assert.ok(cfg.LR_ROUNDS_USE >= 3 && cfg.LR_ROUNDS_USE <= 6);
    assert.strictEqual(cfg.SRCS_PER_THEME, 24, 'section quick uses all selected archives per theme');
  });

  it('section quick small requested count: still enough P1 breadth for multi-source mix when count < 36', () => {
    const keys = Array.from({ length: 24 }, (_, i) => 't' + i);
    const sources = new Array(18).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 16,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.ok(cfg.P1_ROUNDS >= 2 && cfg.P1_ROUNDS <= 6, 'small grid: enough P1 rounds for breadth');
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 2 && cfg.P1_TERMS_PER_ROUND <= 5, 'small grid: multiple terms per P1 wave');
    assert.ok(cfg.LR_ROUNDS_USE <= 6, 'LR stays bounded for small grids');
  });

  it('N=2 all archives: microFocus needs enough P1 breadth (not 2 rounds × 1 term)', () => {
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys: ['sacred_geometry', 'cosmological_diagrams'],
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.N, 2);
    assert.strictEqual(cfg.microFocus, true);
    assert.strictEqual(cfg.ultraFocus, false);
    assert.ok(cfg.P1_ROUNDS >= 3 && cfg.P1_ROUNDS <= 6);
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 2 && cfg.P1_TERMS_PER_ROUND <= 5);
    assert.ok(cfg.LR_ROUNDS_USE >= 4);
  });

  it('N=3 all archives: caps maxTotal and LR so 2–3 theme runs do not chase count×72 pool depth', () => {
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys: ['lydian', 't2', 't3'],
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.N, 3);
    assert.strictEqual(cfg.veryFewThemes, true);
    assert.strictEqual(cfg.ultraFocus, false);
    assert.ok(cfg.maxTotal <= 1300, 'maxTotal should be capped vs count×72');
    assert.ok(cfg.maxTotal >= 200);
    assert.ok(cfg.P1_ROUNDS <= 2);
    assert.ok(cfg.LR_ROUNDS_USE <= 3);
  });

  it('N=5 count=24 fewMultiWide: keep long P1/LR segments (not 10s floor — museum chains need room)', () => {
    const keys = ['musical_instruments', 'animals_in_art', 'water_maritime', 'love_courtship', 'games_sports'];
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 24,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.fewMultiWide, true);
    assert.ok(cfg.P1_PASS_CAP >= 30000, 'mid-size fewMultiWide grids must not use tiny P1_PASS_CAP');
    assert.ok(cfg.LR_CAP >= 28000);
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 3, 'fewMultiWide ≥18 cells: ≥3 terms/P1 round for early pool depth');
  });

  it('N=7 multi-archive: fewMultiWide matches 3–8 theme fast path', () => {
    const keys = Array.from({ length: 7 }, (_, i) => 't' + i);
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.N, 7);
    assert.strictEqual(cfg.sectionQuick, false);
    assert.strictEqual(cfg.fewMultiWide, true);
    assert.strictEqual(cfg.wideMultiTightOrchestration, true);
    assert.strictEqual(cfg.riskProfile, 'few_multi_wide');
    assert.ok(cfg.CONCURRENCY >= 44 && cfg.CONCURRENCY <= 56, 'fewMultiWide: higher overlap so slow APIs do not serialize the run');
    assert.ok(cfg.fetchN >= 70 && cfg.fetchN <= 110, 'fewMultiWide: wider pages vs perSource-only ~15');
    assert.ok(cfg.bucketCapPerSource >= 52, 'fewMultiWide: widened per-source bucket cap should apply');
    assert.ok(cfg.fetchN_P1 >= 85, 'fewMultiWide: P1 row cap matches dedicated fewMultiWide boost');
    assert.ok(cfg.maxTotal <= 1800 && cfg.maxTotal >= 1000, 'fewMultiWide: deeper pool target than old ~760–1100 cap');
    assert.ok(cfg.P1_ROUNDS >= 5 && cfg.P1_ROUNDS <= 7, '48-cell fewMultiWide: deeper P1 before fuse');
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 3 && cfg.P1_TERMS_PER_ROUND <= 5);
    assert.ok(cfg.LR_ROUNDS_USE >= 6 && cfg.LR_ROUNDS_USE <= 8);
    assert.strictEqual(cfg.uxSearchWallMs, 130000);
    assert.strictEqual(cfg.hardCeilingMs, 130000);
    assert.ok(cfg.P1_PASS_CAP >= 30000, 'fewMultiWide: long P1 segment so wiki queue can drain');
  });

  it('N=40 count=48 multi-archive: section quick — deep P1/LR for full grid (not shallow cap for 25–56)', () => {
    const keys = Array.from({ length: 40 }, (_, i) => 't' + i);
    const sources = new Array(12).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.strictEqual(cfg.bulkRecallMode, false);
    assert.ok(cfg.P1_ROUNDS >= 4 && cfg.P1_ROUNDS <= 6, '48-cell wide section: same P1 floor as 9–24 (debug 26)');
    assert.ok(cfg.LR_ROUNDS_USE >= 5 && cfg.LR_ROUNDS_USE <= 8);
    assert.strictEqual(cfg.uxSearchWallMs, 120000);
    assert.strictEqual(cfg.hardCeilingMs, 120000);
    assert.strictEqual(cfg.LATTICE_WAVES, 0, 'no bulk lattice straggler');
  });

  it('N=16 count=48 section quick: long UX wall + deep P1 (debug 26 whole-row search)', () => {
    const keys = Array.from({ length: 16 }, (_, i) => 't' + i);
    const sources = new Array(24).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 24,
    });
    assert.strictEqual(cfg.sectionQuick, true);
    assert.strictEqual(cfg.fewMultiWide, false);
    assert.ok(cfg.P1_ROUNDS >= 4 && cfg.P1_ROUNDS <= 7);
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 4 && cfg.P1_TERMS_PER_ROUND <= 6);
    assert.strictEqual(cfg.uxSearchWallMs, 120000);
    assert.strictEqual(cfg.hardCeilingMs, 120000);
  });

  it('N=57 multi-archive is bulk, not section quick', () => {
    const keys = Array.from({ length: 57 }, (_, i) => 't' + i);
    const sources = new Array(12).fill(null);
    const cfg = buildSearchConfig({
      keys,
      count: 48,
      sourcesToQuery: sources,
      srcRaw: 'all',
      totalArchiveCount: 22,
    });
    assert.strictEqual(cfg.sectionQuick, false);
    assert.strictEqual(cfg.bulkRecallMode, true);
  });
});
