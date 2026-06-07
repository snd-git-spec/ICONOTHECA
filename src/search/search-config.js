'use strict';

const { buildRiskPolicy } = require('./orchestration/search-policy');
const { applyDiscoverProfile } = require('./orchestration/discover-profile');

/**
 * Pure tuning: theme count, grid size, which archives are selected, and full catalog size.
 * @param {{ keys: string[], count: number, sourcesToQuery: unknown[], srcRaw: string, totalArchiveCount: number }} p
 */
function buildSearchConfig(p) {
  var keys = p.keys;
  var count = p.count;
  var sourcesToQuery = p.sourcesToQuery;
  var srcRaw = p.srcRaw;
  var totalArchiveCount = p.totalArchiveCount;
  var continuation = !!p.continuation;
  var N = keys.length;
  var singleArchive = sourcesToQuery.length === 1;
  var perTheme = Math.ceil(count / Math.max(keys.length, 1)) + 4;
  var perSource = Math.max(perTheme + 4, 8);

  // ── Scale behaviour with number of themes ────────────────────────────────
  // With 26 themes, running all 24 sources × 5+ passes = ~4,000+ API calls.
  // Scale down aggressively: fewer sources per theme and fewer rounds.
  var fewThemes     = N <= 8;
  var veryFewThemes = N <= 3;
  var microFocus    = N <= 2; // 1–2 themes: cycle more distinct randTerms per pass (large per-theme vocab)
  var ultraFocus    = N === 1; // single theme: maximum term throughput + pool depth vs microFocus
  // 9–56 themes × all archives: match ≤8-style orchestration (deep maxTotal, long P1/LR caps, full SRCS_PER_THEME,
  // randTerm — no bulk dedup assembly, no bulk maxTotal ceiling, no LR_USE min(8) killer). Typical “whole row”
  // picks (e.g. 24–48 themes) stay here; true bulk only for catalog-scale (57+ themes) selections.
  var sectionQuick   = !singleArchive && N > 8 && N <= 56;
  var bulkRecallMode = !singleArchive && N > 56;
  /** 3–8 themes × all archives — same fan-out discipline as sectionQuick (sparse bootstrap, tight dry-skip). */
  var fewMultiWide   = !singleArchive && N >= 3 && N <= 8;
  /** Unified “wide multi-archive” tuning: few-medium theme counts, not bulk catalog. */
  /** Also single-theme × all archives: same producer scoring / endgame focus as few-multi (otherwise every P2/LR wave hits ~28 sources and wall time explodes). */
  var wideMultiTightOrchestration = sectionQuick || fewMultiWide || (ultraFocus && !singleArchive && N === 1);

  // Few themes: ask APIs for many more rows per query — they rank poorly vs MUST_MATCH but fill the pool.
  var fetchN = microFocus
    ? Math.min(220, Math.max(perSource * 3, Math.max(72, count * 3)))
    : perSource;
  // One museum + many themes: one term × one pass starves the grid — ask for more rows per API call.
  if (singleArchive && !microFocus) {
    fetchN = Math.max(fetchN, Math.min(96, 20 + Math.ceil(count * 0.75)));
  }
  // Multi-archive + many themes (e.g. whole section = 28 themes): perSource-only fetchN (~10) + MUST_MATCH
  // left tiny pools (~11 images). Ask for wider result pages like single-archive boosts.
  if (!singleArchive && !microFocus && N > 8) {
    fetchN = Math.max(fetchN, Math.min(96, 28 + Math.ceil(count * 1.1)));
  }
  // 3–8 themes × all archives: without this, perSource stays ~11–15 → tiny fetchN / fetchN_P1 and hundreds of
  // mostly-empty timedQuery calls while MUST_MATCH + relevance eat the page (see iconothica-search-debug fewMultiWide).
  if (!singleArchive && !microFocus && fewMultiWide) {
    fetchN = Math.max(fetchN, Math.min(108, 30 + Math.ceil(count * 1.12)));
  }
  if (bulkRecallMode && !microFocus) {
    fetchN = Math.max(fetchN, Math.min(120, 48 + Math.ceil(count * 1.5)));
  }
  var bucketCapPerSource = microFocus ? Math.min(400, perSource * 6) : perSource;
  if (!singleArchive && !microFocus && fewMultiWide) {
    bucketCapPerSource = Math.max(bucketCapPerSource, Math.min(108, 22 + Math.ceil(count * 0.72)));
  }
  if (singleArchive && !microFocus && N > 8) {
    bucketCapPerSource = Math.max(bucketCapPerSource, Math.min(80, 12 + Math.ceil(count / 3)));
  }
  if (singleArchive) {
    bucketCapPerSource = Math.max(bucketCapPerSource, Math.min(300, count * 4 + N * 2));
  }
  if (bulkRecallMode && !microFocus) {
    bucketCapPerSource = Math.max(bucketCapPerSource, Math.min(220, count * 4 + N * 3));
  }

  // Do not force the N>12→16 floor for sectionQuick — keep the same overlap intent as few-themes multi (24+).
  var CONCURRENCY   = (N > 12 && !( !singleArchive && sectionQuick)) ? 16 : microFocus ? 32 : (fewThemes || sectionQuick) ? 28 : N > 6 ? 12 : 10;
  if (singleArchive && N > 24) CONCURRENCY = Math.min(24, CONCURRENCY + 6);
  // One archive + ~10–64 themes: previous settings ran 100+ heavy API chains (P2×5 + LR×3) → 60s+ with no grid.
  if (singleArchive && !microFocus && N > 8 && N <= 64) CONCURRENCY = Math.min(36, CONCURRENCY + 14);
  if (!singleArchive && N > 12 && N <= 64) CONCURRENCY = Math.min(32, CONCURRENCY + 12);
  if (ultraFocus && !singleArchive) CONCURRENCY = Math.min(72, Math.max(52, CONCURRENCY + 24));
  // Multi-archive many themes: need overlap so slow JSON + wiki queue do not serialize the whole run.
  if (!singleArchive && (bulkRecallMode || sectionQuick) && N > 1) {
    CONCURRENCY = Math.min(36, Math.max(28, CONCURRENCY));
  }
  // Section rows (9–56 themes): high overlap so P1’s large task fan-out does not serialize on CONCURRENCY.
  if (!singleArchive && sectionQuick && N >= 9 && N <= 56) {
    var secConcCeil = N <= 28 ? 72 : 64;
    var secConcFloor = N <= 28 ? 60 : 52;
    CONCURRENCY = Math.min(secConcCeil, Math.max(CONCURRENCY, secConcFloor));
  }
  // 3–8 themes × all archives: same “wide” pain as section picks — keep overlap high so one slow API does not serialize the run.
  if (!singleArchive && fewMultiWide) {
    CONCURRENCY = Math.min(56, Math.max(CONCURRENCY, 44));
  }
  // Wikimedia-only: very high CONCURRENCY piles onto the global Commons queue and provokes mass throttling
  // (HTML “reduce your request rate”) → empty buckets. The wiki layer already caps parallel HTTP.
  if (singleArchive && sourcesToQuery.length === 1) {
    var _onlySrc = sourcesToQuery[0];
    if (_onlySrc && _onlySrc.name === 'fetchWikimedia') {
      CONCURRENCY = Math.min(CONCURRENCY, 8);
    }
  }
  // Few themes: many more passes + huge candidate pool — relevance filters eat most hits.
  // Many themes + single archive: one P1 round only tries one random term per theme — far too few.
  // 2–3 themes: fewer P1 rounds — partials + P2/LR still fill the pool (faster first paint).
  // 2–3 themes: microFocus uses fewer P1 rounds — chunked P1 + P2 fill breadth faster than one huge round.
  var P1_ROUNDS     = (N > 8 && singleArchive)
    ? (N <= 64
        ? Math.min(2, Math.max(1, Math.ceil(N / 34)))
        : Math.min(5, Math.max(2, Math.ceil(N / 28))))
    : (N > 8
        ? (bulkRecallMode && N > 12
            ? (count >= 48 ? 6 : count >= 36 ? 5 : 4)
            : N > 28 ? 5 : (N > 20 ? 4 : 3))
        : veryFewThemes ? (ultraFocus ? 5 : (microFocus ? 2 : 3)) : fewThemes ? 3 : 2);
  // 24+ themes × all archives: task fan-out is huge — a few extra P1 rounds materially improves pool depth before fuse.
  if (!singleArchive && bulkRecallMode && N >= 24) {
    P1_ROUNDS = Math.min(9, P1_ROUNDS + 2);
  }
  // 12–36 themes × all archives: mid-size sections often stopped at tiny pools (e.g. single-digit images) — add depth.
  // Large grids (48) need another full pass so the pool can approach requested count.
  if (!singleArchive && bulkRecallMode && N >= 12 && N <= 36 && !ultraFocus) {
    P1_ROUNDS = Math.min(9, P1_ROUNDS + (count >= 48 ? 2 : 1));
  }
  // Sources per theme: with many themes + a *subset* of archives, rotate a capped slice for cost.
  // When the user selects "All archives" (default), use every source in sourcesToQuery — capping at 15
  // while 22 exist made logs confusing and skipped APIs users explicitly included.
  var tieredSrcCap =
    N > 32 ? 18
      : N > 16 ? 15
      : N > 8 ? 12
      : N > 4 ? (fewThemes ? (singleArchive ? totalArchiveCount : 12) : 16)
      : totalArchiveCount;
  var SRCS_PER_THEME;
  if (singleArchive) {
    SRCS_PER_THEME = sourcesToQuery.length;
  } else if (srcRaw === 'all') {
    SRCS_PER_THEME = sourcesToQuery.length;
  } else {
    SRCS_PER_THEME = Math.min(sourcesToQuery.length, tieredSrcCap);
  }
  // Medium section + bulk: use every selected archive each wave (tiered cap was skipping half the museums).
  if (!singleArchive && (bulkRecallMode || sectionQuick)) {
    SRCS_PER_THEME = sourcesToQuery.length;
  }
  // Do not cap SRCS_PER_THEME for 9–28 theme section rows: a 14–22 ceiling dropped many archives from *every*
  // theme’s P1 slice — mosaics looked like 1–2 APIs despite “all archives”. Concurrency + wall budget bound work.
  // P2 refills thin themes. Multi-archive: include large section picks (was N<=64 only — dropped P2 for 65+ themes).
  var P2_ENABLED    = (N <= 12) || (singleArchive && N <= 120) || (!singleArchive && N <= 128);
  var LR_ROUNDS     = (singleArchive && N > 8)
    ? (N <= 64
        ? Math.min(5, Math.max(2, Math.ceil(count / 20)))
        : Math.min(8, Math.max(3, Math.ceil(N / 30))))
    : (N > 16
        ? Math.min(6, Math.max(3, Math.ceil(count / 12)))
        : (veryFewThemes ? 4 : fewThemes ? (singleArchive ? 5 : 3) : N > 8 ? 3 : 4));
  // Pass 1: bounded timeouts (LR/P2 use full P1_CAP). Lower caps → faster wall time; rely on curated terms + bucketAdd.
  var P1_CAP  = microFocus ? 8000 : 4200;
  // sectionQuick is *not* few-themes for timeouts: 4–6s caps + global Wikimedia queue → almost every wiki task
  // times out before HTTP starts; pool stays ~20 for a minute while relevance is fine — the orchestration is starved.
  var P1_PASS_CAP = microFocus ? 5200 : (fewThemes && !sectionQuick) ? 4000 : P1_CAP;
  var fetchN_P1 = microFocus ? Math.min(160, fetchN)
    : fewThemes ? Math.min(140, fetchN)
    : sectionQuick ? Math.min(102, fetchN)
    : fetchN;
  // UltraFocus (single theme × many archives): strict MUST_MATCH/noise guards can reject most rows.
  // Asking each API for a wider first page increases early "accept" throughput without increasing request count.
  if (ultraFocus && !singleArchive) {
    fetchN_P1 = Math.min(220, Math.max(fetchN_P1, 160));
  }
  if (fewMultiWide && !singleArchive && !microFocus) {
    fetchN_P1 = Math.min(168, Math.max(fetchN_P1, Math.min(155, 36 + Math.ceil(count * 1.05))));
  }
  if (!singleArchive && !microFocus && N > 8) {
    fetchN_P1 = Math.min(130, Math.max(fetchN_P1, Math.min(96, 32 + Math.ceil(count * 0.85))));
  }
  if (!singleArchive && !microFocus && sectionQuick) {
    fetchN_P1 = Math.min(132, Math.max(fetchN_P1, Math.min(118, 34 + Math.ceil(count * 0.9))));
  }
  if (bulkRecallMode && !microFocus) {
    fetchN_P1 = Math.min(250, Math.max(fetchN_P1, Math.min(200, 80 + Math.ceil(count * 1.35))));
  }
  // Bulk P1 row cap was ~145+ — blows V&A page_size math, Met object fan-out, and wall time; 96 is plenty for MUST_MATCH filtering.
  if (bulkRecallMode && !microFocus && !singleArchive) {
    fetchN_P1 = Math.min(96, fetchN_P1);
  }
  var WIKI_CAP = 10000;
  /** sectionQuick: slightly lower than bulk/few-multi — 32s wiki queue + 32s pass cap doubled wall time per wave. */
  var wikiCapEffective = WIKI_CAP;
  if (!singleArchive && (bulkRecallMode || fewMultiWide)) {
    wikiCapEffective = 32000;
  } else if (!singleArchive && sectionQuick && count >= 48) {
    // 16-theme × 48-cell sections: 19s wiki floor + global queue → fetchWikimedia 0 accepts (debug 26).
    wikiCapEffective = 28000;
  } else if (!singleArchive && sectionQuick) {
    wikiCapEffective = 19000;
  }
  var LR_CAP  = microFocus ? 9000 : 4500;
  // Single museum: Met (search + many object requests), V&A (search + fallback page), etc. use HTTP_MS up to
  // 14s per hop. P1_PASS_CAP was 4.4–8s → timedQuery in doSearch fired first → [] every task → pool 0 for minutes.
  // Align with bulk multi-archive scale (tens of seconds), not multi-archive concurrency.
  if (singleArchive && !ultraFocus) {
    P1_PASS_CAP = Math.max(P1_PASS_CAP, 30000);
    P1_CAP = Math.max(P1_CAP, 28000);
    LR_CAP = Math.max(LR_CAP, 28000);
  }
  if (singleArchive && ultraFocus) {
    P1_PASS_CAP = Math.max(P1_PASS_CAP, 22000);
    P1_CAP = Math.max(P1_CAP, 20000);
    LR_CAP = Math.max(LR_CAP, 20000);
  }
  if (!singleArchive && !microFocus && N > 8 && N <= 64) {
    P1_CAP = Math.max(P1_CAP, N > 20 ? 6800 : 5200);
    P1_PASS_CAP = Math.max(P1_PASS_CAP, N > 20 ? 6200 : 4800);
    LR_CAP = Math.max(LR_CAP, N > 20 ? 6800 : 5200);
  }
  if (!singleArchive && !microFocus && N > 24 && N <= 64) {
    P1_CAP = Math.max(P1_CAP, 8000);
    P1_PASS_CAP = Math.max(P1_PASS_CAP, 7400);
    LR_CAP = Math.max(LR_CAP, 8000);
  }
  // Multi-archive medium + bulk: long segment so Commons can drain; sectionQuick alone uses tighter caps for wall time.
  if ((bulkRecallMode || sectionQuick || fewMultiWide) && !microFocus && !singleArchive) {
    if (sectionQuick && !bulkRecallMode) {
      // Was 20/19/18s — empty Met/Openverse tasks dominated wall time; capMs still honored for slow museums.
      P1_PASS_CAP = Math.max(P1_PASS_CAP, 11500);
      P1_CAP = Math.max(P1_CAP, 10800);
      LR_CAP = Math.max(LR_CAP, 10200);
    } else {
      P1_PASS_CAP = Math.max(P1_PASS_CAP, 32000);
      P1_CAP = Math.max(P1_CAP, 30000);
      LR_CAP = Math.max(LR_CAP, 28000);
    }
  }
  // fewMultiWide (3–8 themes) + non-bulk: the branch above sets 32s/task — first P1 wave can block on one slow API.
  // Only apply tight caps for *tiny* grids (≤16 cells): at 17–40 cells the 10–12s floor timed out Met/V&A/IIIF chains
  // before HTTP completed → empty buckets (e.g. all five RECURRING FORMS themes × default 24-cell grid).
  if (fewMultiWide && !microFocus && !singleArchive && !bulkRecallMode && count <= 16) {
    P1_PASS_CAP = Math.min(P1_PASS_CAP, count <= 12 ? 10000 : 12000);
    P1_CAP = Math.min(P1_CAP, count <= 12 ? 11000 : 13000);
    LR_CAP = Math.min(LR_CAP, count <= 12 ? 10000 : 12000);
  }
  // 9–22 themes: do not trim P1 caps **below** section floors — that timed out slow museums while 2 fast APIs filled the grid.
  if (!singleArchive && sectionQuick && !bulkRecallMode && !microFocus && N >= 9 && N <= 22) {
    P1_PASS_CAP = Math.max(P1_PASS_CAP, 11200);
    P1_CAP = Math.max(P1_CAP, 10800);
    LR_CAP = Math.max(LR_CAP, 10500);
  }
  // Single-theme + all archives: balance queue wait (Commons) vs wall time — prior 10s caps + 36s speed wall → ~2 pool.
  if (ultraFocus && !singleArchive) {
    P1_PASS_CAP = Math.min(15000, Math.max(P1_PASS_CAP, 11000));
    P1_CAP = Math.min(17000, Math.max(P1_CAP, 13000));
    LR_CAP = Math.min(15000, Math.max(LR_CAP, 12000));
  }
  // Single-theme + all archives is also `microFocus` (N<=2). Do not slash P1/LR caps here — cutting 9000→6000ms
  // on LR made slow museums return [] while Met/Wikimedia filled the grid, yielding 2-source assemblies.
  // Candidate pool before assembly — must stay >> count or thin themes return empty grids.
  // Multi-archive + N>8 used count*2 (too small): P1 stopped at ~96 rows while hundreds of API tasks
  // were still queued — final assemble had far fewer than `count` unique viable rows.
  var maxTotal      = (singleArchive && N > 8)
    ? Math.min(count * 60, Math.max(count * 18, N * 12))
    : (count * (N > 8 ? Math.min(20, Math.max(6, Math.ceil(N / 6))) : veryFewThemes ? (ultraFocus ? 120 : 72) : fewThemes ? 40 : 8));
  // Multi-archive: allow a much deeper pool so P1/LR do not stop while the grid is still short.
  if (!singleArchive && N > 8) {
    maxTotal = Math.max(maxTotal, Math.min(2500, count * Math.min(N, 48)));
  }
  // Bulk: extra floor toward few-themes-style depth (count×40) — thin multipliers (count×6…20) starved the pool.
  if (!singleArchive && bulkRecallMode && N > 8) {
    maxTotal = Math.max(maxTotal, Math.min(8000, count * 36));
  }
  // Bulk: the floor above can push maxTotal to ~1700+ for 48 images. P2/LR gates use totalBuckets() < maxTotal;
  // without a ceiling, multi-archive runs keep scheduling LR waves long after a 48-cell grid is achievable.
  if (!singleArchive && bulkRecallMode && N > 8) {
    // Softer than count×8 — still caps runaway LR when pool is deep enough for the grid.
    maxTotal = Math.min(maxTotal, Math.min(2600, Math.max(count * 14, count + Math.floor(N * 16))));
  }
  if (!singleArchive && bulkRecallMode) {
    // Bulk (57+ themes): cap catalog-scale pool targets so bulk runs do not chase huge depths for a 48-cell grid.
    var bulkCap = Math.min(6000, Math.max(count * 20, 1200 + N * 18));
    maxTotal = Math.min(maxTotal, bulkCap);
  }
  // Single-theme + all archives: cap pool target so P2/LR do not chase catalog depth — but count×12 (~576 for 48)
  // paired with slow fan-out made “hundreds in pool” unreachable before the UX wall; allow ~900–1200 for large grids.
  if (!singleArchive && ultraFocus) {
    maxTotal = Math.min(maxTotal, Math.min(1400, Math.max(720, count * 16)));
  }
  // Medium multi-archive sections: bounded pool target so P2/LR/saturation do not run for minutes on empty HTTP.
  // Section picks: floor pool depth so P1 + relevance still have material to assemble diverse grids.
  if (sectionQuick) {
    var secFloor;
    if (count >= 48) {
      secFloor = Math.min(3200, count * 26 + N * 22);
    } else if (N >= 20) {
      secFloor = Math.min(3000, count * 26 + N * 20);
    } else {
      secFloor = Math.min(3600, count * 42);
    }
    maxTotal = Math.max(maxTotal, secFloor);
    var secCap = (N >= 9 && N <= 28 && count >= 48)
      ? Math.min(2400, Math.max(count * 16, 480 + N * 24))
      : Math.min(1600, Math.max(count * 13, 420 + N * 18));
    maxTotal = Math.min(maxTotal, secCap);
  }
  // 3–8 themes × all archives: pool target was ~760–1100 for 48×4 — starved P2/LR before diverse accepts landed.
  if (fewMultiWide && !microFocus && !singleArchive) {
    var fmwPool = Math.max(560, count * 17 + N * 28 + Math.min(280, Math.floor(count * 2.2)));
    maxTotal = Math.min(maxTotal, Math.min(3400, fmwPool));
  }
  if (sectionQuick && !microFocus) {
    P1_ROUNDS = Math.min(7, Math.max(N >= 20 ? 5 : 4, P1_ROUNDS));
  }

  // microFocus: one term per P1 wave — fewer concurrent calls per round so slow sources do not block first paint.
  // Single archive + many themes: 2 terms/theme/P1 round fills the pool without extra full passes (faster than P2×5).
  // Multi-archive: raise terms/round so each P1 wave hits more distinct queries × all sources (breadth + speed).
  // Single theme × all archives: more distinct terms per P1 wave → better cross-source mix.
  var P1_TERMS_PER_ROUND = ultraFocus ? (singleArchive ? 4 : 8)
    : (singleArchive && N > 8 && N <= 64 ? 2
      : (!singleArchive && N > 12 && N <= 56 ? (count >= 48 ? 5 : (count >= 36 ? 4 : 3))
        : (!singleArchive && N > 8 && N <= 48 ? 3 : (singleArchive && N > 24 ? 2 : 1))));
  if (!singleArchive && bulkRecallMode && N >= 24 && N <= 72) {
    P1_TERMS_PER_ROUND = Math.min(6, P1_TERMS_PER_ROUND + 1);
  }
  // 10–56 themes × all archives + large grid: extra P1 depth — +2 rounds × extra terms made many runs 2+ minutes of [].
  if (!singleArchive && bulkRecallMode && N >= 10 && N <= 56 && count >= 48) {
    P1_TERMS_PER_ROUND = Math.min(5, P1_TERMS_PER_ROUND + (N >= 24 ? 1 : 0));
    P1_ROUNDS = Math.min(9, P1_ROUNDS + 1);
  }
  // Mid-size bulk (10–24 themes, large grid): one extra P1 round (was +2 → ~18 P1 rounds / 75s+ empty).
  if (!singleArchive && bulkRecallMode && N >= 10 && N <= 24 && count >= 48) {
    P1_ROUNDS = Math.min(9, P1_ROUNDS + 1);
  }
  // sectionQuick: small grids still need enough P1 breadth for multi-source mix — do not cap rounds at 2.
  if (sectionQuick && !microFocus) {
    if (count <= 12) {
      P1_ROUNDS = Math.min(5, Math.max(2, P1_ROUNDS));
    } else if (count <= 24) {
      P1_ROUNDS = Math.min(6, Math.max(3, P1_ROUNDS));
    }
    // Mid-size grids: keep term depth (was −1 for N>16 — starved thin sections).
    if (count < 48 && count > 24 && N > 16) {
      P1_TERMS_PER_ROUND = Math.max(3, P1_TERMS_PER_ROUND);
    }
  }
  // sectionQuick + full grid: deep P1 so many archives + themes contribute before P2/LR.
  if (sectionQuick && !microFocus && count >= 48) {
    if (N >= 9 && N <= 56) {
      P1_ROUNDS = Math.max(5, Math.min(7, P1_ROUNDS));
      P1_TERMS_PER_ROUND = Math.max(4, Math.min(6, Math.max(P1_TERMS_PER_ROUND, 4)));
    }
  }
  // 3–8 themes × 48 cells: many terms × rounds × all sources for pool depth + diversity.
  if (fewMultiWide && !microFocus && count >= 48 && !continuation) {
    P1_ROUNDS = Math.min(8, Math.max(6, P1_ROUNDS));
    P1_TERMS_PER_ROUND = Math.max(4, Math.min(6, Math.max(P1_TERMS_PER_ROUND, 4)));
  }
  if (fewMultiWide && !microFocus && count >= 24 && count < 48) {
    P1_ROUNDS = Math.min(6, Math.max(P1_ROUNDS, 4));
  }
  if (continuation && fewMultiWide && !microFocus && count >= 48) {
    P1_ROUNDS = Math.min(6, Math.max(P1_ROUNDS, 4));
    P1_TERMS_PER_ROUND = Math.max(3, Math.min(4, Math.max(P1_TERMS_PER_ROUND, 3)));
  }
  // 3–8 themes, grid < 48: base P1_TERMS_PER_ROUND was 1 (N≤8 branch) — one random term × full source roster → sparse pool + slow first paint (e.g. 4 themes, tens of seconds for first rows).
  if (fewMultiWide && !microFocus && !singleArchive && count < 48) {
    // ≥18 cells: floor 3 terms/round so the first P1 wave fans out (with anchor-biased sampling) instead of ~2 images in ~10s.
    var fmwTermFloor = count >= 18 ? 3 : 2;
    P1_TERMS_PER_ROUND = Math.max(fmwTermFloor, Math.min(4, Math.max(P1_TERMS_PER_ROUND, fmwTermFloor)));
    if (count <= 16) {
      P1_ROUNDS = Math.min(P1_ROUNDS, 2);
    }
  }
  // Multi + 13+ themes: extra LR wave — section-wide (e.g. all Manuscripts & Books) needs API recall before MUST_MATCH pares the pool.
  var LR_ROUNDS_USE      = ultraFocus ? LR_ROUNDS + 1 : microFocus ? LR_ROUNDS + 1
    : (singleArchive && N > 24 ? LR_ROUNDS + 1 : (!singleArchive && N > 12 ? LR_ROUNDS + 1 : LR_ROUNDS));
  if (!singleArchive && bulkRecallMode && N >= 24) {
    LR_ROUNDS_USE = Math.min(8, LR_ROUNDS_USE + 1);
  }
  if (!singleArchive && bulkRecallMode && N >= 12 && N <= 36 && count >= 36) {
    LR_ROUNDS_USE = Math.min(10, LR_ROUNDS_USE + 2);
  }
  if (!singleArchive && bulkRecallMode && N >= 20 && N <= 56 && count >= 48) {
    LR_ROUNDS_USE = Math.min(14, LR_ROUNDS_USE + 2);
  }
  // Large grids: floor LR depth — was 12+ waves (multi-minute); keep recall without open-ended last-resort.
  if (!singleArchive && bulkRecallMode && count >= 48) {
    LR_ROUNDS_USE = Math.min(10, Math.max(LR_ROUNDS_USE, 6));
  }
  if (!singleArchive && bulkRecallMode && N > 8) {
    LR_ROUNDS_USE = Math.min(LR_ROUNDS_USE, 8);
  }
  if (sectionQuick && !microFocus && count >= 36) {
    LR_ROUNDS_USE = Math.min(7, LR_ROUNDS_USE + 1);
  }
  // 48-cell section grids need more LR headroom than 16-cell; cap was 6 → LR stuck at 2 in diagnostics.
  if (sectionQuick && !microFocus) {
    var _lrCapSection = count >= 48 ? 8 : 6;
    LR_ROUNDS_USE = Math.min(_lrCapSection, LR_ROUNDS_USE);
  }
  if (sectionQuick && !microFocus && count >= 48) {
    LR_ROUNDS_USE = Math.min(8, Math.max(5, LR_ROUNDS_USE));
  }
  if (fewMultiWide && !microFocus && count >= 48 && !continuation) {
    LR_ROUNDS_USE = Math.min(8, Math.max(6, LR_ROUNDS_USE));
  }
  if (fewMultiWide && !microFocus && count >= 24 && count < 48) {
    LR_ROUNDS_USE = Math.min(7, Math.max(5, LR_ROUNDS_USE));
  }
  if (continuation && fewMultiWide && !microFocus && count >= 48) {
    LR_ROUNDS_USE = Math.min(7, Math.max(5, LR_ROUNDS_USE));
  }
  // 9–22 themes × all archives: previously slashed P1 to 2 rounds (sparse pools, 1–2 APIs). Prefer depth + speed via concurrency.
  if (!singleArchive && sectionQuick && !microFocus && !bulkRecallMode && N >= 9 && N <= 22) {
    P1_ROUNDS = Math.min(6, Math.max(4, P1_ROUNDS));
    P1_TERMS_PER_ROUND = Math.max(4, Math.min(5, P1_TERMS_PER_ROUND));
  }
  // Single theme × all archives: tiny grids stay shallow (fast first paint). Large grids (48) used the same 2×3 P1
  // as 6-cell runs — only ~6 distinct term waves before fuse while randTerms repeated (debug 19: astrology, 2 pool rows).
  if (ultraFocus && !singleArchive) {
    if (count >= 48) {
      P1_ROUNDS = Math.min(8, Math.max(6, P1_ROUNDS));
      P1_TERMS_PER_ROUND = Math.min(8, Math.max(6, P1_TERMS_PER_ROUND));
      LR_ROUNDS_USE = Math.min(10, Math.max(7, LR_ROUNDS_USE));
      LR_ROUNDS = Math.min(8, Math.max(6, LR_ROUNDS));
    } else if (count >= 36) {
      P1_ROUNDS = Math.min(6, Math.max(4, P1_ROUNDS));
      P1_TERMS_PER_ROUND = Math.min(6, Math.max(4, P1_TERMS_PER_ROUND));
      LR_ROUNDS_USE = Math.min(8, Math.max(5, LR_ROUNDS_USE));
      LR_ROUNDS = Math.min(6, Math.max(4, LR_ROUNDS));
    } else {
      P1_ROUNDS = Math.min(2, Math.max(2, P1_ROUNDS));
      P1_TERMS_PER_ROUND = Math.min(3, Math.max(2, P1_TERMS_PER_ROUND));
      LR_ROUNDS_USE = Math.min(4, Math.max(3, LR_ROUNDS_USE));
      LR_ROUNDS = Math.min(4, Math.max(3, LR_ROUNDS));
    }
  }

  // fetchWikimedia* waits in a global queue (sources.js) before HTTP; timedQuery starts when the task is
  // scheduled, so a 32s cap often fired before the queue reached the request → [] for almost every wiki call.
  var wikiTimedQueryCap = (microFocus && !singleArchive)
    ? Math.min(88000, Math.max(LR_CAP, 22000) + 32000)
    : Math.min(180000, Math.max(LR_CAP, wikiCapEffective) + 90000);
  // 9–56 themes × all archives: the default branch above was LR/wikiEffective + 90s (~100s per Commons task).
  // fetchWikimedia uses this cap (not P1_PASS_CAP), so each wave could sit behind multi-minute wiki slots — “stuck then burst”.
  // fewMultiWide already clamps in index.js; align section rows to the same order of magnitude (~queue + one slow HTML).
  if (!singleArchive && sectionQuick && !bulkRecallMode) {
    wikiTimedQueryCap = Math.min(wikiTimedQueryCap, 38000);
  }

  var LATTICE_WAVES = (!singleArchive && bulkRecallMode) ? 5 : 0;

  // 2–3 themes × all archives: count×72 maxTotal + 4 LR waves kept totalBuckets() < maxTotal for ages while
  // the grid was already full-but-“not diverse” — extra API volume with little benefit.
  if (!singleArchive && !bulkRecallMode && veryFewThemes && !ultraFocus) {
    maxTotal = Math.min(maxTotal, Math.max(160, count * 24 + Math.min(140, N * 36)));
    P1_ROUNDS = Math.min(P1_ROUNDS, 2);
    LR_ROUNDS_USE = Math.min(LR_ROUNDS_USE, 3);
    LR_ROUNDS = Math.min(LR_ROUNDS, 3);
  }
  // 2 themes × all archives: microFocus but not ultraFocus — undo the veryFewThemes P1=2×1 starvation (serial chunk-10
  // waves across ~20+ sources). N=3 is not microFocus; this block does not run for N=3.
  if (!singleArchive && microFocus && !ultraFocus) {
    P1_ROUNDS = Math.min(6, Math.max(3, P1_ROUNDS));
    P1_TERMS_PER_ROUND = Math.min(5, Math.max(2, P1_TERMS_PER_ROUND));
    LR_ROUNDS_USE = Math.min(6, Math.max(4, LR_ROUNDS_USE));
  }
  // Single theme × all archives + small grid: count×120 maxTotal made P2/LR/saturation run hundreds of waves while
  // timedQuery was ~99% empty (strict theme + MUST_MATCH) — 3+ minute runs for 6 cells.
  if (!singleArchive && ultraFocus && count <= 12) {
    maxTotal = Math.min(maxTotal, Math.min(220, count * 14 + 48));
    P1_ROUNDS = Math.min(P1_ROUNDS, 2);
    P1_TERMS_PER_ROUND = Math.min(P1_TERMS_PER_ROUND, count <= 8 ? 2 : 3);
    LR_ROUNDS_USE = Math.min(LR_ROUNDS_USE, count <= 8 ? 2 : 3);
    LR_ROUNDS = Math.min(LR_ROUNDS, 3);
  }

  var uxSearchWallMs;
  var riskProfile;
  // Hard, non-extendable UX ceilings (ms from t0) per profile.
  if (singleArchive) {
    // Wikimedia (and other single-source chains) share a global HTTP queue; 30s often killed runs while the
    // first wave was still draining — pool 0 at 24s with ticker activity. Give enough wall for queue + P1/LR.
    uxSearchWallMs = Math.min(120000, Math.max(52000, 38000 + Math.min(22000, Math.floor((count || 24) * 520))));
    riskProfile = 'single_archive';
  } else if (ultraFocus) {
    // 48-cell single-theme needs time for many P1/LR waves + slow museums / wiki queue (was 60s fuse at ~62s empty APIs).
    // Small single-theme grids should never take ~1 minute.
    // Keep larger grids permissive, but cap small interactive runs much lower.
    uxSearchWallMs = count >= 48 ? 120000 : (count <= 24 ? 56000 : 42000);
    riskProfile = 'ultra_focus_wide';
  } else if (microFocus) {
    // N=2 × all archives: 30s completion fuse was stopping while timedQuery was still ~97% empty
    // (slow museums + wiki queue); align with ultraFocus 60s so more sources can land before fuse.
    uxSearchWallMs = 60000;
    riskProfile = 'micro_focus_wide';
  } else if (veryFewThemes) {
    // 35–45s walls stranded multi-archive runs at pool≈6 while APIs were still warming (user: 44s, pool 6).
    uxSearchWallMs = 100000;
    riskProfile = 'very_few_multi';
  } else if (fewMultiWide) {
    // Large grid: headroom for Commons queue + slow IIIF; small grids stay interactive.
    uxSearchWallMs = count >= 48 ? 130000 : 110000;
    riskProfile = 'few_multi_wide';
  } else if (sectionQuick) {
    // 48-cell whole rows (9–56 themes): 60s / 110s both stranded sparse APIs + 16-theme 2×2 P1 (debug 26).
    uxSearchWallMs = count >= 48 ? 120000 : (N >= 9 ? 110000 : 60000);
    riskProfile = 'section_quick';
  } else if (bulkRecallMode) {
    uxSearchWallMs = 120000;             // true bulk catalog (57+ themes)
    riskProfile = 'bulk_recall';
  } else {
    uxSearchWallMs = 60000;
    riskProfile = 'default_multi';
  }

  var cfgOut = {
    N, singleArchive, continuation, fewThemes, veryFewThemes, microFocus, ultraFocus, sectionQuick, bulkRecallMode,
    fewMultiWide, wideMultiTightOrchestration,
    riskProfile,
    hardCeilingMs: uxSearchWallMs,
    uxSearchWallMs: uxSearchWallMs,
    perTheme, perSource, fetchN, fetchN_P1, bucketCapPerSource,
    CONCURRENCY, P1_ROUNDS, P1_TERMS_PER_ROUND, P1_CAP, P1_PASS_CAP,
    LR_ROUNDS, LR_ROUNDS_USE, LR_CAP, WIKI_CAP, wikiCapEffective, wikiTimedQueryCap,
    SRCS_PER_THEME, P2_ENABLED, LATTICE_WAVES, maxTotal,
    skipGlobalUrlDedup: true,
  };

  applyDiscoverProfile(cfgOut, {
    N: N,
    count: count,
    singleArchive: singleArchive,
    continuation: continuation,
    keys: keys,
  });

  var riskPolicy = buildRiskPolicy({
    N: N,
    count: count,
    continuation: continuation,
    singleArchive: singleArchive,
    ultraFocus: ultraFocus,
    microFocus: microFocus,
    fewThemes: fewThemes,
    veryFewThemes: veryFewThemes,
    fewMultiWide: fewMultiWide,
    sectionQuick: sectionQuick,
    bulkRecallMode: bulkRecallMode,
    riskProfile: riskProfile,
    uxSearchWallMs: cfgOut.uxSearchWallMs,
    hardCeilingMs: cfgOut.hardCeilingMs,
    LATTICE_WAVES: LATTICE_WAVES,
    discoverProfile: cfgOut.discoverProfile,
  });

  cfgOut.riskPolicy = riskPolicy;
  cfgOut.hardCeilingMs = cfgOut.uxSearchWallMs;
  return cfgOut;
}

module.exports = { buildSearchConfig };
