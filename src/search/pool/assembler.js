'use strict';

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
   *   fewThemes: boolean,
   *   sectionQuick: boolean,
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
    this.fewThemes = cfg.fewThemes;
    this.sectionQuick = cfg.sectionQuick;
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
    // Section row picks (9–56 themes × all archives): sqrt-only floor allows need≈5 with 24 APIs — grid looks
    // “diverse enough” legally while one aggregator hogs slots; require more museums when q is large.
    // Cap the ceil(N/2.5) bump for mid-N (e.g. N=23 → 10) so we do not require 10 museums when ~8 is achievable.
    if (this.sectionQuick && !this.bulkRecallMode && !this.singleArchive && q >= 10) {
      var bump = Math.ceil(N / 2.5);
      if (N <= 32) bump = Math.min(bump, 8);
      need = Math.max(need, Math.min(q, Math.max(7, bump)));
    }
    var theoretical = Math.min(q, need);
    var have = this.distinctSourcesInBuckets();
    if (have <= 0) return theoretical;
    var elapsed = Date.now() - this.searchT0;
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
      if (this.sectionQuick && sourcesToQuery.length >= 6 && elapsed < 45000 && distinct < 3) return false;
      var minDistinct = this.minDistinctSourcesForGrid();
      if (distinct < minDistinct) {
        // Count must win near the wall when the pool is already rich enough to fill the grid and
        // the run is only missing one marginal source in assembly.
        var nearWallRelax =
          this.sectionQuick &&
          elapsed > 45000 &&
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
    var _gk = 0;
    while (_gk < srcKeys.length) {
      var _lenEq = buckets[srcKeys[_gk]].length;
      var _gj = _gk + 1;
      while (_gj < srcKeys.length && buckets[srcKeys[_gj]].length === _lenEq) _gj++;
      if (_gj - _gk > 1) {
        var _chunk = srcKeys.slice(_gk, _gj);
        shuffle(_chunk);
        for (var _gc = 0; _gc < _chunk.length; _gc++) srcKeys[_gk + _gc] = _chunk[_gc];
      }
      _gk = _gj;
    }
    var ptrs = {}; srcKeys.forEach(function(s){ ptrs[s] = 0; });
    var out = []; var seenF = {};
    function fk(w){ return cleanUrl(w.downloadUrl||w.thumbnailUrl||'').toLowerCase().split('?')[0]; }
    var self = this;
    function baseCapForSource(s, denom) {
      var cap = Math.max(2, Math.ceil((n * 0.94) / denom));
      if (/wikimedia commons/i.test(String(s))) {
        cap = Math.min(cap, Math.max(5, Math.ceil(n * 0.22)));
      }
      return cap;
    }
    function relaxedCapForSource(s, denom) {
      var base = baseCapForSource(s, denom);
      var relaxed = base + Math.max(1, Math.ceil(n / 24));
      if (/wikimedia commons/i.test(String(s))) {
        relaxed = Math.min(relaxed, Math.max(5, Math.ceil(n * 0.26)));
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
    function perSourceCap(s) {
      if (srcKeys.length <= 1) return n;
      if (!singleArchive && srcKeys.length > 1) {
        // When only a handful of sources actually have rows, do not let source balancing block the
        // requested grid size. The user asked for `n`; if 2–3 sources are all we have, use them.
        if (srcKeys.length <= 3) return n;
        if (srcKeys.length === 4) return Math.max(Math.ceil(n * 0.75), 6);
        var distWant = self.minDistinctSourcesForGrid();
        // If the pool only barely meets the distinct-source bar, source caps can mathematically prevent
        // the grid from ever reaching `n` even with dozens of unique rows available.
        if (srcKeys.length <= distWant + 1) return n;
        var denom = Math.max(srcKeys.length, Math.min(sourcesToQuery.length, distWant));
        var cap = baseCapForSource(s, denom);
        // If source balancing itself makes the requested grid unreachable, disable the cap.
        if (cappedSupply(function(key) { return baseCapForSource(key, denom); }) < n) return n;
        return cap;
      }
      var frac = (microFocus && N === 2) ? 0.45 : microFocus ? 0.92 : ((fewThemes || sectionQuick) && N > 1 ? 0.42 : 0.6);
      if (s === 'Europeana') return Math.max(Math.ceil(n * (microFocus ? 0.45 : 0.35)), 4);
      return Math.max(Math.ceil(n * frac), 6);
    }
    var cnt = {};
    if (bulkRecallMode && !singleArchive && N >= 10) {
      var floorOrder = keys.slice();
      shuffle(floorOrder);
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
            var kf = fk(wf);
            if (seenF[kf]) continue;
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
          if (!seenF[fk(w2)]){ seenF[fk(w2)]=true; out.push(w2); cnt[s2]=(cnt[s2]||0)+1; anyL=true; break; }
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
        var base = perSourceCap(s);
        if (srcKeys.length <= 1) return n;
        if (!singleArchive && srcKeys.length > 1) {
          if (srcKeys.length <= 3) return n;
          if (srcKeys.length === 4) return Math.max(Math.ceil(n * 0.85), 8);
          var distWantRelaxed = self.minDistinctSourcesForGrid();
          if (srcKeys.length <= distWantRelaxed + 1) return n;
          var denomRelaxed = Math.max(srcKeys.length, Math.min(sourcesToQuery.length, distWantRelaxed));
          var r = relaxedCapForSource(s, denomRelaxed);
          if (cappedSupply(function(key) { return relaxedCapForSource(key, denomRelaxed); }) < n) return n;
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
      // Final count-priority sweep: if the pool has enough unique URLs, never strand the grid short
      // just because round-robin source balancing exhausted itself awkwardly.
      for (var _lsi = srcKeys.length - 1; _lsi >= 0 && out.length < n; _lsi--) {
        var _ls = srcKeys[_lsi];
        var _lb = buckets[_ls];
        for (var _lbi = 0; _lbi < _lb.length && out.length < n; _lbi++) {
          var _lw = _lb[_lbi];
          var _lk = fk(_lw);
          if (seenF[_lk]) continue;
          seenF[_lk] = true;
          out.push(_lw);
          cnt[_ls] = (cnt[_ls] || 0) + 1;
        }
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
    return out.slice(0, n);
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
