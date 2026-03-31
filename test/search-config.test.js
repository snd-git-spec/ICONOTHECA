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
    assert.ok(cfg.P1_TERMS_PER_ROUND >= 2 && cfg.P1_TERMS_PER_ROUND <= 4, 'single-theme all-archives: shallow wide P1');
    assert.ok(cfg.P1_ROUNDS >= 2 && cfg.P1_ROUNDS <= 3, 'single-theme all-archives: minimal P1 rounds');
    assert.ok(cfg.LR_ROUNDS_USE >= 3 && cfg.LR_ROUNDS_USE <= 5, 'single-theme all-archives: capped LR waves');
    assert.ok(cfg.CONCURRENCY >= 50 && cfg.CONCURRENCY <= 80, 'single-theme all-archives: high concurrency');
    assert.ok(cfg.wikiTimedQueryCap >= 48000 && cfg.wikiTimedQueryCap <= 95000, '1–2 themes × all archives: wiki cap allows queue drain');
    assert.strictEqual(cfg.uxSearchWallMs, 60000, 'ultraFocus multi-archive UX wall ~60s hard ceiling');
    assert.strictEqual(cfg.riskProfile, 'ultra_focus_wide');
    assert.strictEqual(cfg.hardCeilingMs, 60000);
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
    assert.ok(cfg.LR_ROUNDS_USE <= 3);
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
    assert.ok(cfg.maxTotal >= 520 && cfg.maxTotal <= 1000, '48-cell section: capped pool target to limit empty-yield churn');
    assert.ok(cfg.fetchN_P1 <= 110, 'section P1 page trimmed for faster MUST_MATCH passes');
    assert.ok(cfg.P1_ROUNDS >= 2 && cfg.P1_ROUNDS <= 3);
    assert.ok(cfg.LR_ROUNDS_USE <= 2, 'section quick: minimal LR waves');
    assert.ok(cfg.CONCURRENCY >= 28, 'section-wide uses high overlap like few-themes multi, not N>12=16 floor');
    assert.ok(
      cfg.P1_PASS_CAP >= 10000 && cfg.P1_PASS_CAP <= 14000,
      'section quick: ~11s P1 cap so empty museums time out quickly',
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
    assert.strictEqual(cfg.P1_ROUNDS, 2);
    assert.ok(cfg.LR_ROUNDS_USE <= 2);
    assert.strictEqual(cfg.SRCS_PER_THEME, 24);
  });

  it('section quick small requested count: fewer P1 rounds/terms and no extra LR bump when count < 36', () => {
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
    assert.ok(cfg.P1_ROUNDS <= 2, 'small grid: cap P1 depth');
    assert.ok(cfg.P1_TERMS_PER_ROUND <= 2, 'small grid: one fewer term slot than count=48 section');
    assert.ok(cfg.LR_ROUNDS_USE <= 4, 'no sectionQuick +1 LR when count < 36');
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
    assert.strictEqual(cfg.CONCURRENCY, 24);
    assert.ok(cfg.fetchN >= 70 && cfg.fetchN <= 96, 'fewMultiWide: wider pages vs perSource-only ~15');
    assert.ok(cfg.bucketCapPerSource >= 48, 'fewMultiWide: widened per-source bucket cap should apply');
    assert.ok(cfg.fetchN_P1 >= 70, 'fewMultiWide: P1 row cap matches N>8-style boost');
    assert.ok(cfg.maxTotal <= 1100 && cfg.maxTotal >= 700, 'fewMultiWide: pool target not count×40 (~1920)');
    assert.ok(cfg.P1_ROUNDS <= 2 && cfg.LR_ROUNDS_USE <= 2, '48-cell fewMultiWide: shallow P1/LR vs 500+ HTTP fan-out');
    assert.ok(cfg.P1_PASS_CAP >= 30000, 'fewMultiWide: long P1 segment so wiki queue can drain');
  });

  it('N=40 multi-archive: section quick (same fast path as 9–32 — not bulkRecallMode)', () => {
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
    assert.ok(cfg.P1_ROUNDS <= 3, 'wide section: shallow P1 vs bulk');
    assert.ok(cfg.LR_ROUNDS_USE <= 3, 'wide section: capped LR like 9–32');
    assert.strictEqual(cfg.LATTICE_WAVES, 0, 'no bulk lattice straggler');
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
