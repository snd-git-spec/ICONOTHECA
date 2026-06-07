'use strict';

const { imageUrlFingerprint } = require('../../sources');
const { normalizeAggregatorTitleKey } = require('./bucket-pool');
const { mesoamericanPreColumbianNoiseReject } = require('../relevance/noise-guards');

function mesoamericanAssemblyRowOk(w) {
  if (!w) return false;
  var comb = ((w.title || '') + ' ' + (w.description || '') + ' ' + (w.artist || '') + ' ' +
    (w.source || '') + ' ' + [w.downloadUrl, w.thumbnailUrl, w.archiveUrl].filter(Boolean).join(' '));
  return !mesoamericanPreColumbianNoiseReject(comb);
}

/**
 * Grid assembly, diversity/satisfaction rules, and assembly-cache snapshots for doSearch.
 * Lifted from doSearch closure (Milestone 1 modularisation).
 */
class PoolAssembler {
  /**
   * @param {*} pool — BucketPool instance
   * @param {{
   *   keys: string[],
   *   count: number,
   *   N: number,
   *   singleArchive: boolean,
   *   bulkRecallMode: boolean,
   *   microFocus: boolean,
   *   ultraFocus: boolean,
   *   fewThemes: boolean,
   *   sectionQuick: boolean,
   *   fewMultiWide: boolean,
   *   sourcesToQuery: unknown[],
   *   searchT0: number,
   *   allowWorkAbsoluteEnd: number,
   *   shuffle: (arr: unknown[]) => void,
   *   cleanUrl: (u: string) => string,
   * }} cfg
   */
  constructor(pool, cfg) {
    this.pool = pool;
    this.keys = cfg.keys;
    this.count = cfg.count;
    this.N = cfg.N;
    this.singleArchive = cfg.singleArchive;
    this.bulkRecallMode = cfg.bulkRecallMode;
    this.microFocus = cfg.microFocus;
    this.ultraFocus = !!cfg.ultraFocus;
    this.fewThemes = cfg.fewThemes;
    this.sectionQuick = cfg.sectionQuick;
    this.fewMultiWide = !!cfg.fewMultiWide;
    this.sourcesToQuery = cfg.sourcesToQuery;
    this.searchT0 = cfg.searchT0;
    this.allowWorkAbsoluteEnd = cfg.allowWorkAbsoluteEnd;
    this.shuffle = cfg.shuffle;
    this.cleanUrl = cfg.cleanUrl;
    /** Cached snapshot: recompute when buckets change. */
    this._asmCacheTb = -1;
    this._asmCacheLen = 0;
    this._asmCacheSat = false;
  }

  get buckets() {
    return this.pool.buckets;
  }

  totalBuckets() {
    return this.pool.totalBuckets();
  }

  /** Distinct `w.source` museum/aggregator labels in an assembled slice (not fetcher count). */
  distinctRecordSourcesInAssembly(out) {
    if (!out || !out.length) return 0;
    var seen = {};
    for (var i = 0; i < out.length; i++) {
      var w = out[i];
      if (w && w.source) seen[w.source] = true;
    }
    return Object.keys(seen).length;
  }

  /** Distinct non-empty bucket keys (record sources) currently in the pool. */
  distinctSourcesInBuckets() {
    var buckets = this.buckets;
    return Object.keys(buckets).filter(function(s) {
      return buckets[s] && buckets[s].length > 0;
    }).length;
  }

  /** Require several archives in the assembly when the pool can supply them — never require more distinct
   * sources than actually appear in buckets (niche themes may only exist under 2–3 museums).
   * While totalBuckets < count, keep the theoretical bar only; capping by `have` during growth made
   * minDistinct=1 with a handful of rows look “diverse enough” relative to a tiny early pool. */
  minDistinctSourcesForGrid() {
    var q = this.sourcesToQuery.length;
    if (q <= 1) return 1;
    var tier = Math.ceil(Math.sqrt(q));
    var need = Math.max(3, tier - 1);
    var N = this.N;
    if (N >= 36) {
      need = Math.max(need, Math.min(q, Math.max(10, Math.ceil(N / 4))));
    } else if (N >= 20) {
      need = Math.max(need, Math.min(q, Math.max(8, Math.ceil(N / 5))));
    } else if (N >= 10) {
      need = Math.max(need, Math.min(q, Math.max(5, Math.ceil(N / 6))));
    }
    // 3–8 themes × all archives: sqrt(q) still yields need≈5–6 — cap so we aim for 3–5 museums, not six.
    if (!this.singleArchive && this.fewMultiWide && this.N >= 3 && this.N <= 8) {
      var capFm = this.N <= 4 ? 4 : this.N <= 6 ? 5 : 5;
      need = Math.min(need, Math.max(3, capFm));
    }
    // Section row picks (9–56 themes × all archives): push diversity without pinning need to 7+ for modest N.
    // `Math.max(7, bump)` made minDistinct=7 for N≈10–14 (bump≈4–6) — grids could not “satisfy” for 60s+
    // while the pool already had 5–6 sources contributing rows.
    if (this.sectionQuick && !this.bulkRecallMode && !this.singleArchive && q >= 10) {
      var bump = Math.ceil(N / 2.5);
      if (N <= 32) bump = Math.min(bump, 8);
      var diversityFloor = N <= 14 ? 4 : N <= 22 ? 5 : N <= 32 ? 6 : 7;
      need = Math.max(need, Math.min(q, Math.max(diversityFloor, Math.min(bump, 8))));
    }
    // Single theme × all archives: sqrt(q) still wants ~5 museums; V&A+Commons+one more often fill the grid first.
    // While totalBuckets < count, line below used to return theoretical=5 — "satisfied" stayed false for 60s+ until
    // a 5th archive responded. Cap the ask and relax toward `have` early so the run can complete and stream rows.
    if (!this.singleArchive && this.ultraFocus && this.N === 1 && q >= 6) {
      need = Math.min(need, 4);
    }
    var theoretical = Math.min(q, need);
    var have = this.distinctSourcesInBuckets();
    if (have <= 0) return theoretical;
    var elapsed = Date.now() - this.searchT0;
    if (!this.singleArchive && this.ultraFocus && this.N === 1 && q >= 6) {
      theoretical = Math.min(theoretical, 4);
      if (elapsed > 6000 && have >= 1) {
        theoretical = Math.min(theoretical, Math.max(3, Math.min(have, 4)));
      }
      if (elapsed > 14000 && have >= 2) {
        theoretical = Math.min(theoretical, have);
      }
    }
    // 3–8 themes × all archives: sqrt(q) can require 4+ museums while only 1–2 APIs ever return rows. While
    // totalBuckets < count we used to return full `theoretical` here — assembly could not satisfy until 70s+ relax
    // even with AIC+Wellcome already in the pool (user saw ~87s for 2 sources). Cap need to `have` after short waits.
    var fewMultiWide = !this.singleArchive && !this.bulkRecallMode && this.fewThemes && !this.sectionQuick && this.N >= 3 && this.N <= 8;
    if (fewMultiWide) {
      if (elapsed > 12000 && have >= 1 && have < theoretical) {
        theoretical = Math.min(theoretical, Math.max(1, have));
      }
      if (have >= 2 && elapsed > 20000) theoretical = Math.min(theoretical, have);
      else if (have >= 1 && elapsed > 35000) theoretical = Math.min(theoretical, have);
    }
    // 9–56 themes × all archives: while the pool is still thin, lower the distinct-source bar after a wait so
    // assembly/peek does not assume 8–10 museums exist when only ~5 buckets ever get rows (user saw 500s+ / tiny pool).
    var sectionQuickWide = !this.singleArchive && !this.bulkRecallMode && this.sectionQuick && this.N >= 9;
    if (sectionQuickWide) {
      // Cap required museums to what the pool actually has, but never collapse to a one-source "complete"
      // grid early in a multi-archive run just because Wikimedia can fill the requested count by itself.
      if (elapsed > 12000 && have >= 2 && have < theoretical) {
        theoretical = Math.min(theoretical, Math.max(2, have));
      }
      // When the pool is still materially short late in a 60s section-wide run, do not require every
      // contributing source to appear in the final grid. A 25–35 row pool with 6–7 tiny sources cannot
      // satisfy a 48-cell grid if minDistinct remains pinned to 7.
      if (this.totalBuckets() < this.count && elapsed > 25000 && have >= 5) {
        theoretical = Math.min(theoretical, Math.max(5, Math.ceil(have * 0.7)));
      }
      if (have >= 5 && elapsed > 38000) theoretical = Math.min(theoretical, have);
      else if (have >= 4 && elapsed > 72000) theoretical = Math.min(theoretical, have);
    }
    if (this.totalBuckets() < this.count) return theoretical;
    var singleArchive = this.singleArchive;
    var bulkRecallMode = this.bulkRecallMode;
    var fewThemes = this.fewThemes;
    var sectionQuick = this.sectionQuick;
    if (!singleArchive && have < theoretical) {
      var now = Date.now();
      // If the pool is already large enough to fill the grid but only a few record-source buckets exist,
      // do not require unreachable diversity for minutes. After a short wait, cap to what exists.
      // This prevents “pool=90, sources=3, assembled<48” stalls.
      if (have >= 3 && elapsed > 25000) return Math.min(theoretical, have);
      if (have >= 2 && elapsed > 60000) return Math.min(theoretical, have);
      if (bulkRecallMode) {
        if (have >= 2 && elapsed > 35000) return Math.min(theoretical, have);
        if (elapsed > 90000) return Math.min(theoretical, have);
      }
      if (!bulkRecallMode && N <= 4) {
        if (have >= 2 && elapsed > 32000) return Math.min(theoretical, have);
        if (have >= 1 && elapsed > 75000) return Math.min(theoretical, have);
      }
      // Previously required have>=6 — stuck at 5 distinct buckets never relaxed (multi-minute runs).
      if (this.sectionQuick && !this.bulkRecallMode && N >= 9 && have >= 5 && elapsed > 38000) {
        return Math.min(theoretical, have);
      }
      if (now >= this.allowWorkAbsoluteEnd - 180000) return Math.min(theoretical, have);
      if (elapsed > 5400000) return Math.min(theoretical, have);
      return theoretical;
    }
    return Math.min(theoretical, have);
  }

  resultsSatisfied(out) {
    var count = this.count;
    if (!out || out.length < count) return false;
    var singleArchive = this.singleArchive;
    var sourcesToQuery = this.sourcesToQuery;
    var distinct = this.distinctRecordSourcesInAssembly(out);
    var elapsed = Date.now() - this.searchT0;
    if (!singleArchive) {
      // Early run: avoid a Commons+one-museum grid — when the pool already has 4+ bucket sources, do not
      // call the grid “satisfied” with only 3 in assembly before ~28s (forces interleaving). If the pool only
      // has 3 producers, minDistinct + caps already govern — do not add an impossible fourth.
      if (
        this.sectionQuick &&
        sourcesToQuery.length >= 6 &&
        elapsed < 28000 &&
        distinct < 4 &&
        this.distinctSourcesInBuckets() >= 4
      ) {
        return false;
      }
      if (this.sectionQuick && sourcesToQuery.length >= 6 && elapsed < 22000 && distinct < 3) return false;
      var minDistinct = this.minDistinctSourcesForGrid();
      if (distinct < minDistinct) {
        // Count must win near the wall when the pool is already rich enough to fill the grid and
        // the run is only missing one marginal source in assembly.
        var nearWallRelax =
          this.sectionQuick &&
          elapsed > 30000 &&
          this.totalBuckets() >= count &&
          distinct >= Math.max(3, minDistinct - 1);
        if (!nearWallRelax) return false;
      }
      return true;
    }
    if (sourcesToQuery.length > 1) {
      if (distinct < this.minDistinctSourcesForGrid()) return false;
    }
    return true;
  }

  assembleResults(n) {
    var buckets = this.buckets;
    var keys = this.keys;
    var singleArchive = this.singleArchive;
    var bulkRecallMode = this.bulkRecallMode;
    var microFocus = this.microFocus;
    var fewThemes = this.fewThemes;
    var sectionQuick = this.sectionQuick;
    var sourcesToQuery = this.sourcesToQuery;
    var N = this.N;
    var shuffle = this.shuffle;
    var cleanUrl = this.cleanUrl;
    var srcKeys = Object.keys(buckets).filter(function(s){ return buckets[s].length > 0; });
    srcKeys.sort(function(a, b){
      var la = buckets[a].length;
      var lb = buckets[b].length;
      if (la !== lb) return la - lb;
      return a.localeCompare(b);
    });
    /** While the pool is still short of the requested grid, avoid random shuffles so each `assembleResults`
     * call extends the same prefix — required for SSE partial deltas (`partial.slice(lastSent)`). */
    var thinPool = this.pool.totalBuckets() < n;
    var _gk = 0;
    while (_gk < srcKeys.length) {
      var _lenEq = buckets[srcKeys[_gk]].length;
      var _gj = _gk + 1;
      while (_gj < srcKeys.length && buckets[srcKeys[_gj]].length === _lenEq) _gj++;
      if (_gj - _gk > 1) {
        var _chunk = srcKeys.slice(_gk, _gj);
        if (thinPool) {
          _chunk.sort(function(a, b) { return String(a).localeCompare(String(b)); });
        } else {
          shuffle(_chunk);
        }
        for (var _gc = 0; _gc < _chunk.length; _gc++) srcKeys[_gk + _gc] = _chunk[_gc];
      }
      _gk = _gj;
    }
    var ptrs = {}; srcKeys.forEach(function(s){ ptrs[s] = 0; });
    var out = []; var seenF = {};
    /** Wikimedia/Flickr: cap near-duplicate titles in the grid (pool may still hold more). */
    var seenAggTitle = {};
    function fk(w) {
      var u = (w && (w.downloadUrl || w.thumbnailUrl)) ? String(w.downloadUrl || w.thumbnailUrl) : '';
      var fp = u ? imageUrlFingerprint(u) : '';
      if (fp) return fp;
      return cleanUrl(u).toLowerCase().split('?')[0];
    }
    var self = this;
    /** Flickr text search can dominate like Commons (debug 21: 44× Flickr, almost all Norse rune stones). */
    function aggHighRecallSource(s) {
      return /wikimedia commons|flickr commons/i.test(String(s));
    }
    /**
     * Open-access museums with very broad collections (AIC ~120k works, Met ~470k) that return
     * results for almost every search term and respond quickly. Without a per-source cap they
     * dominate the grid whenever only a handful of sources have rows — same pathology as Wikimedia
     * but via museum API rather than aggregator category merge.
     */
    function highVolumeMuseumSource(s) {
      return /art institute of chicago|metropolitan museum|te papa tongarewa/i.test(String(s));
    }
    /**
     * When 6+ record sources have pool rows, Met/AIC/Te Papa still respond to almost every query and can
     * take half the mosaic unless assembly caps them — even beside good perSourceCap math for sparse pools.
     */
    function mosaicHighVolumeAssemblyCeiling(s) {
      var sk = srcKeys.length;
      if (sk < 6) return Infinity;
      if (!highVolumeMuseumSource(s)) return Infinity;
      var fair = Math.max(4, Math.min(Math.ceil(n * 0.15), Math.floor(n / Math.min(sk, 12))));
      if (/te papa tongarewa/i.test(String(s))) {
        fair = Math.min(fair, Math.max(3, Math.ceil(n * 0.10)));
      }
      return fair;
    }
    /**
     * When many sources are in the catalog (30+), limit high-volume museums proportionally to their
     * fair share rather than a fixed percentage.  With 30 sources, fair share per museum = n/30; we
     * allow ~2.5× that but no more — so one fast museum can't grab 14 %+ while slower ones are queued.
     */
    function hvMuseumProportionalCap(base) {
      var q = sourcesToQuery.length;
      if (q < 20) return base;
      return Math.min(base, Math.max(2, Math.ceil(n * 2.5 / q)));
    }
    // Large Commons/Flickr buckets often arrive in API page order — shuffle so assembly samples varied imagery.
    // High-volume museums (AIC, Met) also need shuffling: their APIs return results in relevance/date order
    // which clusters similar item types (e.g. many consecutive book pages) — shuffle at a low threshold
    // since their per-search bucket sizes are modest (7–20) and API order dominates visual clustering.
    if (!thinPool) {
      for (var _sh = 0; _sh < srcKeys.length; _sh++) {
        var _sk = srcKeys[_sh];
        if (buckets[_sk] && buckets[_sk].length > 3) {
          if (aggHighRecallSource(_sk) && buckets[_sk].length > n) {
            shuffle(buckets[_sk]);
          } else if (highVolumeMuseumSource(_sk)) {
            shuffle(buckets[_sk]);
          }
        }
      }
    }
    function reserveAggTitleSlot(w, sourceLabel) {
      if (!aggHighRecallSource(sourceLabel)) return true;
      var nk = normalizeAggregatorTitleKey(w.title || '');
      if (!nk) return true;
      var tk = String(w._theme || '') + '::' + nk;
      var maxPer = sectionQuick && N >= 9 ? 1 : 2;
      if ((seenAggTitle[tk] || 0) >= maxPer) return false;
      seenAggTitle[tk] = (seenAggTitle[tk] || 0) + 1;
      return true;
    }
    var fewMwThinPool =
      self.fewMultiWide &&
      !sectionQuick &&
      n >= 48 &&
      self.pool.totalBuckets() < Math.ceil(n * 0.2);
    function aggSlotCapBase() {
      var c = Math.max(4, Math.ceil(n * 0.14));
      if (fewMwThinPool) {
        c = Math.min(Math.ceil(n * 0.26), Math.ceil(c * 1.25));
      }
      // Two rich themes × all archives: keyword + category Commons can flood the pool while other museums stay dry —
      // keep a stricter ceiling so assembly leaves room for other record sources and forces more interleaving.
      if (self.microFocus && !self.singleArchive && self.N <= 2) {
        c = Math.min(c, Math.max(5, Math.ceil(n * 0.14)));
      }
      // 9–56 theme section picks: many parallel Commons category merges — cap how many grid slots Commons can take.
      if (self.sectionQuick && !self.singleArchive && self.N >= 9) {
        c = Math.min(c, Math.max(4, Math.ceil(n * 0.1)));
      }
      return c;
    }
    function aggSlotCapRelaxed() {
      var c = Math.max(4, Math.ceil(n * 0.17));
      if (fewMwThinPool) {
        c = Math.min(Math.ceil(n * 0.28), Math.ceil(c * 1.22));
      }
      if (self.microFocus && !self.singleArchive && self.N <= 2) {
        c = Math.min(c, Math.max(6, Math.ceil(n * 0.18)));
      }
      if (self.sectionQuick && !self.singleArchive && self.N >= 9) {
        c = Math.min(c, Math.max(6, Math.ceil(n * 0.13)));
      }
      return c;
    }
    function baseCapForSource(s, denom) {
      var cap = Math.max(2, Math.ceil((n * 0.94) / denom));
      if (aggHighRecallSource(s)) {
        cap = Math.min(cap, aggSlotCapBase());
      }
      return cap;
    }
    function relaxedCapForSource(s, denom) {
      var base = baseCapForSource(s, denom);
      var relaxed = base + Math.max(1, Math.ceil(n / 24));
      if (aggHighRecallSource(s)) {
        relaxed = Math.min(relaxed, aggSlotCapRelaxed());
      }
      return relaxed;
    }
    function cappedSupply(capFn) {
      var total = 0;
      for (var csi = 0; csi < srcKeys.length; csi++) {
        var src = srcKeys[csi];
        total += Math.min(capFn(src), buckets[src].length);
      }
      return total;
    }
    function perSourceCapRaw(s) {
      if (srcKeys.length <= 1) return n;
      if (!singleArchive && srcKeys.length > 1) {
        // When only a handful of sources actually have rows, do not let source balancing block the
        // requested grid size. The user asked for `n`; if 2–3 sources are all we have, use them.
        // Exception: Wikimedia Commons / Flickr Commons are still high-recall aggregators — without a cap,
        // one bucket (e.g. category merges) can take 40+ slots while other museums only contributed a few rows.
        // Cap (~35% of grid) keeps a spread while still allowing a full grid when other buckets are tiny.
        if (srcKeys.length <= 3) {
          if (aggHighRecallSource(s)) {
            var hiFew = Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.18)));
            return hiFew;
          }
          // High-volume open-access museums (AIC, Met) also need a cap in the sparse-source case —
          // without one they fill 50-60 % of the grid whenever ≤3 sources have rows.
          if (highVolumeMuseumSource(s)) {
            return Math.min(n, hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.26))));
          }
          return n;
        }
        if (srcKeys.length === 4) {
          if (aggHighRecallSource(s)) {
            return Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.2)));
          }
          // 4 sources: non-aggregator cap was ceil(n*0.75) = 18/24 — far too generous for broad museums.
          if (highVolumeMuseumSource(s)) {
            return Math.min(n, hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.26))));
          }
          return Math.max(Math.ceil(n * 0.75), 6);
        }
        var distWant = self.minDistinctSourcesForGrid();
        // If the pool only barely meets the distinct-source bar, relax caps for *non-aggregator* buckets.
        // Never return uncapped `n` for Wikimedia/Flickr — that path produced 40/48 Commons when distWant was met (debug 57).
        // With 30+ sources, srcKeys ≈ distWant+1 fires early while MET/AIC are the only fast responders —
        // keep them proportionally capped so other sources that arrive seconds later get fair slots.
        if (srcKeys.length <= distWant + 1) {
          if (aggHighRecallSource(s)) {
            return Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.2)));
          }
          if (highVolumeMuseumSource(s)) {
            return Math.min(n, hvMuseumProportionalCap(Math.max(3, Math.ceil(n * 0.14))));
          }
          return n;
        }
        var denom = Math.max(srcKeys.length, Math.min(sourcesToQuery.length, distWant));
        var cap = baseCapForSource(s, denom);
        // If source balancing itself makes the requested grid unreachable, loosen — but keep aggregators bounded.
        // High-volume museums: proportional cap prevents MET/AIC from grabbing most slots via thin-pool relaxation.
        if (cappedSupply(function(key) { return baseCapForSource(key, denom); }) < n) {
          if (aggHighRecallSource(s)) {
            return Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.22)));
          }
          if (highVolumeMuseumSource(s)) {
            return Math.min(n, hvMuseumProportionalCap(Math.max(3, Math.ceil(n * 0.14))));
          }
          return n;
        }
        return cap;
      }
      var frac = (microFocus && N === 2) ? 0.45 : microFocus ? 0.92 : ((fewThemes || sectionQuick) && N > 1 ? 0.42 : 0.6);
      if (s === 'Europeana') return Math.max(Math.ceil(n * (microFocus ? 0.45 : 0.35)), 4);
      return Math.max(Math.ceil(n * frac), 6);
    }
    function perSourceCap(s) {
      return Math.min(perSourceCapRaw(s), mosaicHighVolumeAssemblyCeiling(s));
    }
    var cnt = {};
    if (bulkRecallMode && !singleArchive && N >= 10) {
      var floorOrder = keys.slice();
      if (thinPool) {
        floorOrder.sort(function(a, b) { return String(a).localeCompare(String(b)); });
      } else {
        shuffle(floorOrder);
      }
      for (var fi = 0; fi < floorOrder.length && out.length < n; fi++) {
        var tf = floorOrder[fi];
        var hasRow = false;
        for (var gsi = 0; gsi < srcKeys.length && !hasRow; gsi++) {
          var gsk = srcKeys[gsi];
          var bsk = buckets[gsk];
          for (var gbi = 0; gbi < bsk.length; gbi++) {
            if (bsk[gbi]._theme === tf) { hasRow = true; break; }
          }
        }
        if (!hasRow) continue;
        var placedF = false;
        for (var gsi2 = 0; gsi2 < srcKeys.length && !placedF; gsi2++) {
          var gfs = srcKeys[gsi2];
          var bf = buckets[gfs];
          for (var gbj = 0; gbj < bf.length && !placedF; gbj++) {
            var wf = bf[gbj];
            if (wf._theme !== tf) continue;
            if (aggHighRecallSource(gfs) && (cnt[gfs] || 0) >= aggSlotCapBase()) continue;
            var kf = fk(wf);
            if (seenF[kf]) continue;
            if (!reserveAggTitleSlot(wf, gfs)) continue;
            seenF[kf] = true;
            out.push(wf);
            cnt[gfs] = (cnt[gfs] || 0) + 1;
            placedF = true;
          }
        }
      }
    }
    outer2: for (var r2 = 0; r2 < 60; r2++) {
      var anyL = false;
      for (var si2 = 0; si2 < srcKeys.length; si2++) {
        if (out.length >= n) break outer2;
        var s2 = srcKeys[si2];
        var cap = perSourceCap(s2);
        if ((cnt[s2]||0) >= cap){ if (ptrs[s2] < buckets[s2].length) anyL=true; continue; }
        var p2 = ptrs[s2];
        while (p2 < buckets[s2].length) {
          var w2 = buckets[s2][p2++];
          ptrs[s2] = p2;
          if (!seenF[fk(w2)]){
            if (!reserveAggTitleSlot(w2, s2)) continue;
            seenF[fk(w2)]=true; out.push(w2); cnt[s2]=(cnt[s2]||0)+1; anyL=true; break;
          }
        }
        if (p2 < buckets[s2].length) anyL = true;
      }
      if (!anyL) break;
    }
    if (out.length < n) {
      var _fillGuard = 0;
      outerFillCapped: while (out.length < n && _fillGuard < n * (srcKeys.length + 4) * 3) {
        _fillGuard++;
        var _anyFillC = false;
        for (var _sci = 0; _sci < srcKeys.length; _sci++) {
          if (out.length >= n) break outerFillCapped;
          var _sc = srcKeys[_sci];
          if ((cnt[_sc] || 0) >= perSourceCap(_sc)) continue;
          var _pc = ptrs[_sc];
          while (_pc < buckets[_sc].length) {
            var _wc = buckets[_sc][_pc++];
            ptrs[_sc] = _pc;
            if (!seenF[fk(_wc)]) {
              if (!reserveAggTitleSlot(_wc, _sc)) continue;
              seenF[fk(_wc)] = true;
              out.push(_wc);
              cnt[_sc] = (cnt[_sc] || 0) + 1;
              _anyFillC = true;
              break;
            }
          }
        }
        if (!_anyFillC) break;
      }
    }
    if (out.length < n) {
      var _fillGuard2 = 0;
      function perSourceCapRelaxed(s) {
        var base = perSourceCapRaw(s);
        base = Math.min(base, mosaicHighVolumeAssemblyCeiling(s));
        if (srcKeys.length <= 1) return n;
        if (!singleArchive && srcKeys.length > 1) {
          if (srcKeys.length <= 3) {
            if (aggHighRecallSource(s)) {
              return Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.42)));
            }
            if (highVolumeMuseumSource(s)) {
              return Math.min(n, hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.30))));
            }
            return n;
          }
          if (srcKeys.length === 4) {
            if (aggHighRecallSource(s)) {
              return Math.min(Math.max(Math.ceil(n * 0.85), 8), Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.45)));
            }
            if (highVolumeMuseumSource(s)) {
              return Math.min(n, hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.30))));
            }
            return Math.max(Math.ceil(n * 0.85), 8);
          }
          var distWantRelaxed = self.minDistinctSourcesForGrid();
          if (srcKeys.length <= distWantRelaxed + 1) {
            if (aggHighRecallSource(s)) {
              return Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.44)));
            }
            if (highVolumeMuseumSource(s)) {
              return Math.min(n, hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.16))));
            }
            return n;
          }
          var denomRelaxed = Math.max(srcKeys.length, Math.min(sourcesToQuery.length, distWantRelaxed));
          var r = relaxedCapForSource(s, denomRelaxed);
          if (cappedSupply(function(key) { return relaxedCapForSource(key, denomRelaxed); }) < n) {
            if (aggHighRecallSource(s)) {
              return Math.min(n, Math.max(aggSlotCapRelaxed(), Math.ceil(n * 0.52)));
            }
            if (highVolumeMuseumSource(s)) {
              return Math.min(n, hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.16))));
            }
            return n;
          }
          return r;
        }
        return base;
      }
      outerFill: while (out.length < n && _fillGuard2 < n * (srcKeys.length + 4) * 3) {
        _fillGuard2++;
        var _anyFill = false;
        for (var _sfi = 0; _sfi < srcKeys.length; _sfi++) {
          if (out.length >= n) break outerFill;
          var _sf = srcKeys[_sfi];
          if ((cnt[_sf] || 0) >= perSourceCapRelaxed(_sf)) continue;
          var _pf = ptrs[_sf];
          while (_pf < buckets[_sf].length) {
            var _wf = buckets[_sf][_pf++];
            ptrs[_sf] = _pf;
            if (!seenF[fk(_wf)]) {
              if (!reserveAggTitleSlot(_wf, _sf)) continue;
              seenF[fk(_wf)] = true;
              out.push(_wf);
              cnt[_sf] = (cnt[_sf] || 0) + 1;
              _anyFill = true;
              break;
            }
          }
        }
        if (!_anyFill) break;
      }
    }
    if (out.length < n) {
      // Final count-priority sweep: fill the grid without stranding short when caps blocked earlier passes.
      // IMPORTANT: do not walk one huge bucket linearly (API order → long streaks, e.g. CMA Shawabty runs);
      // round-robin across sources so late-fill rows stay mixed like the main assembly loops.
      var _frPtr = {};
      srcKeys.forEach(function(_fs0) {
        _frPtr[_fs0] = 0;
      });
      var _frGuard = 0;
      var _frMax = n * (srcKeys.length + 4) * 6;
      while (out.length < n && _frGuard < _frMax) {
        _frGuard++;
        var _frProg = false;
        for (var _fri = 0; _fri < srcKeys.length && out.length < n; _fri++) {
          var _fs = srcKeys[_fri];
          var _farr = buckets[_fs];
          // Early passes cap aggregators for diversity; only stop here when the grid is almost full —
          // otherwise we strand short (e.g. 36/48) while hundreds of unique Commons rows remain.
          if (aggHighRecallSource(_fs) && (cnt[_fs] || 0) >= aggSlotCapBase() && out.length >= Math.floor(n * 0.88)) {
            continue;
          }
          var _hvMosaicCeil = mosaicHighVolumeAssemblyCeiling(_fs);
          var _hvStop = _hvMosaicCeil < Infinity
            ? _hvMosaicCeil
            : hvMuseumProportionalCap(Math.max(4, Math.ceil(n * 0.18)));
          if (highVolumeMuseumSource(_fs) && (cnt[_fs] || 0) >= _hvStop && out.length >= Math.floor(n * 0.65)) {
            continue;
          }
          var _fpi = _frPtr[_fs];
          while (_fpi < _farr.length) {
            var _fw = _farr[_fpi++];
            _frPtr[_fs] = _fpi;
            var _fk = fk(_fw);
            if (seenF[_fk]) continue;
            if (!reserveAggTitleSlot(_fw, _fs)) continue;
            seenF[_fk] = true;
            out.push(_fw);
            cnt[_fs] = (cnt[_fs] || 0) + 1;
            _frProg = true;
            break;
          }
        }
        if (!_frProg) break;
      }
    }
    if (singleArchive && srcKeys.length === 1) {
      out.sort(function(a, b) {
        var ta = String(a._theme || '');
        var tb = String(b._theme || '');
        if (ta !== tb) return ta < tb ? -1 : 1;
        var na = String(a.title || '');
        var nb = String(b.title || '');
        if (na !== nb) return na < nb ? -1 : na > nb ? 1 : 0;
        return fk(a).localeCompare(fk(b));
      });
    }
    if (N === 1 && keys.length === 1 &&
        (keys[0] === 'mesoamerican' || keys[0] === 'mesoamerican_expanded')) {
      out = out.filter(mesoamericanAssemblyRowOk);
    }
    return out.slice(0, n);
  }

  /**
   * Deterministic, diversity-light slice for SSE when `assembleResults` is still empty (edge cases).
   * Round-robin across record sources (not “all of A then all of B”) so early stream/backfill matches
   * assembly’s cross-museum mix. URL-fingerprint dedupe — stable for a fixed bucket snapshot.
   */
  flatPreviewRows(max) {
    max = Math.max(0, Math.floor(Number(max) || 0));
    if (max <= 0) return [];
    var buckets = this.buckets;
    var cleanUrl = this.cleanUrl;
    function fk(w) {
      var u = (w && (w.downloadUrl || w.thumbnailUrl)) ? String(w.downloadUrl || w.thumbnailUrl) : '';
      var fp = u ? imageUrlFingerprint(u) : '';
      if (fp) return fp;
      return cleanUrl(u).toLowerCase().split('?')[0];
    }
    var srcKeys = Object.keys(buckets).filter(function(s) {
      return buckets[s] && buckets[s].length > 0;
    });
    srcKeys.sort(function(a, b) {
      return String(a).localeCompare(String(b));
    });
    var out = [];
    var seenF = Object.create(null);
    var nop = 0;
    var ptrs = {};
    var ski;
    for (ski = 0; ski < srcKeys.length; ski++) {
      ptrs[srcKeys[ski]] = 0;
    }
    var guard = 0;
    var guardMax = max * (srcKeys.length + 4) * 4;
    while (out.length < max && guard < guardMax) {
      guard++;
      var progressed = false;
      for (var ri = 0; ri < srcKeys.length && out.length < max; ri++) {
        var sk = srcKeys[ri];
        var arr = buckets[sk];
        var pi = ptrs[sk] || 0;
        while (pi < arr.length) {
          var w = arr[pi];
          pi++;
          ptrs[sk] = pi;
          if (!w) continue;
          var k = fk(w);
          if (!k) {
            k = 'nop::' + String(sk) + '::' + String(pi) + '::' + String(nop++);
          }
          if (seenF[k]) continue;
          seenF[k] = true;
          out.push(w);
          progressed = true;
          break;
        }
      }
      if (!progressed) break;
    }
    return out;
  }

  peekAssemblyState() {
    var pool = this.pool;
    var count = this.count;
    var tb = this.totalBuckets();
    if (pool.isAssemblyCacheDirty() || tb !== this._asmCacheTb) {
      var a = this.assembleResults(count);
      this._asmCacheLen = a.length;
      this._asmCacheSat = this.resultsSatisfied(a);
      if (this._asmCacheLen < count) this._asmCacheSat = false;
      this._asmCacheTb = tb;
      pool.clearAssemblyCacheDirty();
    }
    return { tb: tb, len: this._asmCacheLen, sat: this._asmCacheSat };
  }

  /** Fresh assemble — do not trust cache alone for loop exit (bulk multi-theme short-grid bug). */
  gridAssemblyFull() {
    this.pool.markAssemblyCacheDirty();
    return this.resultsSatisfied(this.assembleResults(this.count));
  }

  /** Use in long saturation `while` conditions — `peekAssemblyState` can lag bucket writes and exit early. */
  assembledShortOfCount() {
    this.pool.markAssemblyCacheDirty();
    var count = this.count;
    var ax = this.assembleResults(count);
    if (this.singleArchive) return ax.length < count;
    return ax.length < count || !this.resultsSatisfied(ax);
  }

  /** Skip P2/LR only when the grid is actually done (length + diversity for multi-archive). */
  shouldSkipP2LrBecauseGridDone() {
    var s = this.peekAssemblyState();
    if (this.singleArchive) return s.sat;
    return s.sat;
  }
}

module.exports = { PoolAssembler };
