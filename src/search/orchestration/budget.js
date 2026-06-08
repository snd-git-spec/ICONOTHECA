'use strict';

/** Bulk multi-archive: after soft window, may stop API scheduling if grid already satisfied. */
const BULK_SATURATION_SOFT_MS = 75000;
/** Hard stop for post-P1 saturation phases only (main P1/P2/LR are not counted here). */
const BULK_SATURATION_ABSOLUTE_MS = 150000;
/** Multi-archive: pool can be full and assembly long enough while diversity never clears — stop scheduling API work. */
const DIVERSITY_CHASE_MAX_MS = 40000;
/** 9–56 themes: grid is often full while min-distinct chases impossible museums — stop ~40s sooner than generic multi. */
const DIVERSITY_CHASE_MAX_MS_SECTION_QUICK = 22000;
/** Stop scheduling when total bucket rows stay below `count` and the pool has not grown for this long (empty-yield spam). */
const STAGNATION_NO_GROWTH_MS = 16000;
/** Minimum search age before stagnation can fire (bootstrap needs time for first accepts). */
const STAGNATION_MIN_ELAPSED_MS = 11000;
/** Pool far below target (many themes + strict relevance): stop scheduling much sooner. */
const STAGNATION_NO_GROWTH_MS_THIN = 10000;
const STAGNATION_MIN_ELAPSED_MS_THIN = 7000;
/** Critically thin pool (e.g. &lt; ~30% of target rows): exit fastest. */
const STAGNATION_NO_GROWTH_MS_CRITICAL = 8000;
const STAGNATION_MIN_ELAPSED_MS_CRITICAL = 6000;
/** Extremely thin pool (e.g. first rows trickling): stop all-[] spam sooner. */
const STAGNATION_NO_GROWTH_MS_ULTRA = 5200;
const STAGNATION_MIN_ELAPSED_MS_ULTRA = 4200;

/**
 * P1 soft/hard wall segment, completion fuse, absolute work ceiling, and bulk saturation clock.
 * `allowMoreApiWork` / `shouldAbortTasks` take a per-call context object from `doSearch` (assembly, pool, flags).
 */
class SearchBudget {
  constructor({ singleArchive, N, count, uxWallMs, hardCeilingMs, riskProfile }) {
    this._searchT0 = Date.now();
    this._singleArchive = singleArchive;
    this._N = N;
    this._count = count;
    this._riskProfile = riskProfile || 'default_multi';
    /** Hard UX deadline: no bump/stretch may schedule API work past this (default ≈4h = legacy behaviour if omitted). */
    var hardLimit = (typeof hardCeilingMs === 'number' && hardCeilingMs > 0)
      ? hardCeilingMs
      : uxWallMs;
    this._uxHardEnd = this._searchT0 + (typeof hardLimit === 'number' && hardLimit > 0 ? hardLimit : 14400000);
    this._stoppedAtUxWall = false;

    var softMs = singleArchive
      ? (N <= 14 ? 30000 : N <= 40 ? 24000 : 18000)
      : 42000;
    var hardMs = singleArchive
      ? (N <= 14 ? 52000 : N <= 40 ? 44000 : 36000)
      : (!singleArchive && N > 12
        ? (N > 8 && count >= 36 ? (count >= 48 ? 120000 : 95000) : 78000)
        : (!singleArchive && N > 8 ? 72000 : 68000));
    // Single-theme + all archives: keep a much shorter hard segment; long multi-minute segments
    // were overkill once the pool was already deep and diverse.
    if (!singleArchive && N === 1) {
      // Interactive UX: a single-theme query should return quickly.
      // Scale with requested grid size, but keep the default far below 60s.
      var quickTarget = 16000 + Math.min(24000, Math.floor((count || 24) * 650));
      softMs = Math.min(25000, Math.max(12000, Math.floor(quickTarget * 0.7)));
      hardMs = Math.min(42000, Math.max(20000, quickTarget));
    }
    this._softUntil = this._searchT0 + softMs;
    this._hardUntil = this._searchT0 + hardMs;
    if (singleArchive || (!singleArchive && N > 8)) {
      this._softUntil = this._hardUntil;
    }
    this._hardBudgetExtended = false;

    // 1–3 themes × all archives: was 5min early + 10min late + unbounded fuse bumps + 7min stretch each post-cat wave → 8–15+ min
    // runs with pool already deep (e.g. one theme + Openverse-heavy progress line). Tighten like single-museum discipline.
    var earlyFuseMs = !singleArchive
      ? (N === 1
          ? (22000 + Math.min(26000, Math.floor((count || 24) * 750)))
          : N <= 3 ? 120000 : 1200000)
      : (function earlyFuseSingle() {
          // One museum / one section: a 10-minute API fuse was yielding 8–12+ minute runs while the pool was
          // already huge (e.g. Openverse → mostly V&A) but assembly stayed short — stagnation never fires when tb≥count.
          if (N <= 3) return 90000;
          if (N <= 14) return 150000;
          if (count >= 48 && N > 8) return 360000;
          return 240000;
        })();
    // Bulk catalog only (57+ themes): long early fuse + per-theme extension. Section-sized runs used to inherit
    // +40s×(N−23) and a 20min floor → 5–25+ minute tails while pool stayed ~30 (user: 360s, pool 31).
    if (!singleArchive && N > 56) {
      earlyFuseMs += Math.min(1200000, 40000 * (N - 56));
    }
    // 9–56 themes (section-quick): hard cap ~2–3min main fuse — relevance/MUST_MATCH often plateaus early.
    if (!singleArchive && N > 8 && N <= 56) {
      var capEarlySec = 88000 + Math.min(78000, Math.floor(count * 1650));
      earlyFuseMs = Math.min(earlyFuseMs, capEarlySec);
    }
    // 4–8 themes × all archives: same “absurd 20min fuse” class as old section-wide.
    if (!singleArchive && N > 3 && N <= 8) {
      earlyFuseMs = Math.min(earlyFuseMs, 110000 + Math.min(50000, count * 900));
    }
    this._earlyFuseMs = earlyFuseMs;
    // Single-archive: short late tail. Multi 1–3 themes: short late tail (not +600s) so desperate/saturation cannot run ~15min.
    // 4–56 themes: saturation must not stack a 10-minute late fuse on top of stragglers (360s+ rubbish UX).
    this._lateCompletionFuseMs = singleArchive
      ? (N <= 14 ? 60000 : 120000)
      : N === 1
        ? (24000 + Math.min(26000, Math.floor((count || 24) * 700)))
        : N <= 3
        ? 90000
        : N <= 8
          ? 120000
          : N <= 56
            ? 90000
            : 120000;
    this._completionFuseEarlyEnd = this._searchT0 + this._earlyFuseMs;
    this._completionFuseLateEnd = this._completionFuseEarlyEnd + this._lateCompletionFuseMs;
    this._clampFusesToUxWall();

    this._stoppedAtFuse = false;
    /** True during single-archive fill, multi fill, rescue, and desperate waves — uses late completion fuse in allowMoreApiWork. */
    this.lateSaturationPhase = false;
    /** Hard ceiling for any search profile (single or multi archive, any theme count). */
    this._allowWorkAbsoluteEnd = this._searchT0 + 14400000;
    /** Bulk multi-archive: wall clock from first saturation work. */
    this._bulkSaturationT0 = null;
    /** First time `peekAssemblyState` showed full pool + assembly but not satisfied (diversity chase). */
    this._diversityChaseSince = null;
    this._stoppedAtDiversityChase = false;
    this._stoppedAtNoPotentialNewSource = false;
    this._lastTbSeen = 0;
    this._lastPoolGrowthAt = this._searchT0;
    this._stoppedAtStagnation = false;
    /** Single-archive: assembled row count plateau while pool is already deep — more API calls only duplicate buckets. */
    this._lastMaxAssembledLen = 0;
    this._lastAssembledLenGrowthAt = this._searchT0;
  }

  t0() {
    return this._searchT0;
  }

  get earlyFuseMs() {
    return this._earlyFuseMs;
  }

  get lateCompletionFuseMs() {
    return this._lateCompletionFuseMs;
  }

  get allowWorkAbsoluteEnd() {
    return this._allowWorkAbsoluteEnd;
  }

  get uxHardEnd() {
    return this._uxHardEnd;
  }

  get stoppedAtUxWall() {
    return this._stoppedAtUxWall;
  }

  get riskProfile() {
    return this._riskProfile;
  }

  _clampFusesToUxWall() {
    var u = this._uxHardEnd;
    this._completionFuseEarlyEnd = Math.min(this._completionFuseEarlyEnd, u);
    this._completionFuseLateEnd = Math.min(this._completionFuseLateEnd, u);
    if (this._completionFuseLateEnd < this._completionFuseEarlyEnd) {
      this._completionFuseLateEnd = this._completionFuseEarlyEnd;
    }
  }

  get completionFuseEarlyEnd() {
    return this._completionFuseEarlyEnd;
  }

  get completionFuseLateEnd() {
    return this._completionFuseLateEnd;
  }

  get stoppedAtFuse() {
    return this._stoppedAtFuse;
  }

  get stoppedAtDiversityChase() {
    return this._stoppedAtDiversityChase;
  }

  get stoppedAtStagnation() {
    return this._stoppedAtStagnation;
  }

  get stoppedAtNoPotentialNewSource() {
    return this._stoppedAtNoPotentialNewSource;
  }

  searchSoftOverBudget() {
    return Date.now() > this._softUntil;
  }

  searchHardOverBudget() {
    return Date.now() > this._hardUntil;
  }

  extendHardBudgetOnce(extraMs) {
    if (this._hardBudgetExtended || !this._singleArchive) return;
    this._hardBudgetExtended = true;
    this._hardUntil = Math.min(this._hardUntil + extraMs, this._uxHardEnd);
  }

  get hardUntil() {
    return this._hardUntil;
  }

  set hardUntil(v) {
    this._hardUntil = v;
  }

  get softUntil() {
    return this._softUntil;
  }

  set softUntil(v) {
    this._softUntil = v;
  }

  _bumpCompletionFuse300k() {
    var d = 120000;
    this._completionFuseEarlyEnd += d;
    this._completionFuseLateEnd += d;
    this._clampFusesToUxWall();
  }

  /**
   * Widen completion fuse floors from "now" (final catch-all / last-resort loops in doSearch).
   * @param {number} earlyMs — min time from now for early fuse end
   * @param {number} lateMs — min time from now for late fuse end
   */
  stretchCompletionFuseFromNow(earlyMs, lateMs) {
    // Post-cat / hunt used to pass 7–20 minute offsets *per wave* → multi-minute UX with no benefit once pool plateaus.
    if (this._singleArchive) return;
    if (this._N <= 3) {
      earlyMs = Math.min(earlyMs, 45000);
      lateMs = Math.min(lateMs, 60000);
    } else if (this._N <= 56) {
      earlyMs = Math.min(earlyMs, 75000);
      lateMs = Math.min(lateMs, 90000);
    } else {
      // Bulk catalog: still no 10+ minute single stretch — interactive search is not a batch job.
      earlyMs = Math.min(earlyMs, 240000);
      lateMs = Math.min(lateMs, 240000);
    }
    var now = Date.now();
    this._completionFuseEarlyEnd = Math.max(this._completionFuseEarlyEnd, now + earlyMs);
    this._completionFuseLateEnd = Math.max(this._completionFuseLateEnd, now + lateMs);
    this._clampFusesToUxWall();
  }

  ensureBulkSaturationClock(bulkRecallMode, singleArchive) {
    if (bulkRecallMode && !singleArchive && this._bulkSaturationT0 === null) {
      this._bulkSaturationT0 = Date.now();
    }
  }

  _updateDiversityChaseClock(snap, count) {
    if (!snap || count == null) return;
    if (snap.len >= count && snap.tb >= count && !snap.sat) {
      if (this._diversityChaseSince === null) this._diversityChaseSince = Date.now();
    } else {
      this._diversityChaseSince = null;
    }
  }

  /** @returns {boolean} true when diversity-only unsatisfied state persisted past chase window */
  _diversityChaseTimeExceeded(snap, count, sectionQuick) {
    this._updateDiversityChaseClock(snap, count);
    var maxChase = sectionQuick ? DIVERSITY_CHASE_MAX_MS_SECTION_QUICK : DIVERSITY_CHASE_MAX_MS;
    if (
      snap.len >= count &&
      snap.tb >= count &&
      !snap.sat &&
      this._diversityChaseSince != null &&
      Date.now() - this._diversityChaseSince >= maxChase
    ) {
      this._stoppedAtDiversityChase = true;
      return true;
    }
    return false;
  }

  /**
   * sectionQuick (9–56 themes): grid almost full + pool deep enough → stop scheduling / abort in-flight API work.
   * Shared by allowMoreApiWork + shouldAbortTasks (must stay in sync).
   */
  _trackAssembledLenProgress(snap, now) {
    if (!snap || typeof snap.len !== 'number') return;
    if (snap.len > this._lastMaxAssembledLen) {
      this._lastMaxAssembledLen = snap.len;
      this._lastAssembledLenGrowthAt = now;
    }
  }

  /**
   * Pool already has enough bucket rows for a full grid, but assembly cannot place more (relevance/dedup/diversity).
   * Stagnation is suppressed when tb≥count — without this, single-museum OR 1–3 themes × all archives can spin for minutes.
   */
  _assemblyPlateauWhenPoolFillsGrid(snap, count, elapsed, bulkRecallMode) {
    if (bulkRecallMode) return false;
    if (!this._singleArchive && this._N > 3) return false;
    if (!snap || count == null) return false;
    if (snap.sat) return false;
    if (snap.tb < count) return false;
    if (snap.len >= count) return false;
    if (elapsed < 30000) return false;
    if (Date.now() - this._lastAssembledLenGrowthAt < 26000) return false;
    return true;
  }

  /**
   * Previously stopped API work at ~85% assembled + “deep” pool, which stranded users at 41/48 with no path to
   * `resultsSatisfied`. Filling the requested `count` takes priority over saving API calls mid-grid.
   */
  _sectionQuickPartialEnough(ctx, snap, count, elapsedMs) {
    if (!ctx || !snap || count == null) return false;
    var rp = ctx.riskPolicy || {};
    var ratio = typeof rp.closeEnoughRatio === 'number' ? rp.closeEnoughRatio : 1;
    if (ratio >= 1) return false;
    if (ctx.singleArchive) return false;
    if (!ctx.bulkRecallMode) return false;
    if (elapsedMs < 60000) return false;
    if (snap.len < Math.ceil(count * ratio)) return false;
    if (snap.tb < snap.len) return false;
    return true;
  }

  /**
   * Section-quick (9–56) and few-multi-wide (3–8): do not stagnation-abort while assembly is still far below `count`.
   * Ultra-thin stagnation tiers were stopping runs at ~40–60s with pool≈30 but grid≈9.
   */
  _wideMultiTightDeferStagnation(ctx, snap, count, elapsedMs) {
    if (!ctx || ctx.singleArchive) return false;
    // Section / few-multi (wideMultiTightOrchestration) always defer thin-pool stagnation until UX end.
    // Bulk catalog (57+ themes) used to bail here — stagnation then fired on ultra-thin tiers while APIs warmed.
    if (!ctx.wideMultiTightOrchestration && !ctx.bulkRecallMode) return false;
    if (!snap || count == null) return false;
    if (ctx.mesoamericanUltraFocus && snap.tb > 0 && snap.tb < Math.max(12, Math.floor(count * 0.15)) &&
        elapsedMs >= 32000) {
      return false;
    }
    var uxMs = this._uxHardEnd - this._searchT0;
    var asmFloor = Math.max(12, Math.ceil(count * 0.45));
    // Critically thin pool (≤28% of target) beyond the first-wave grace period: stop deferring so
    // stagnation can fire quickly. Without this, `allowMoreApiWork`'s criticalThin+beyondGrace path
    // would set stagnationOk=true but then this method would override it to false — user saw
    // 33s with pool 2 on a 25-theme search that should have terminated at ~25s.
    var critThinCeil = Math.max(10, Math.floor(count * 0.28));
    // Only when the pool already has rows: allow stagnation to fire after 20s if still critically short.
    // If tb===0, never disable defer here — otherwise combined with `criticalThin && beyondGrace` in
    // allowMoreApiWork, stagnation stops all API work ~20s with zero accepts (strict relevance / slow first wave).
    if (snap.tb > 0 && snap.tb <= critThinCeil && elapsedMs >= 20000) return false;
    // Do not defer for the full 90–110s UX window when the pool is stuck at a small fraction of `count`
    // (MUST_MATCH / sparse APIs → tens of seconds of empty timedQuery). Let stagnation fire so the run
    // ends with whatever rows exist instead of burning ~78s at pool≈7 (user report).
    var thinCeil = Math.max(18, Math.min(count, Math.floor(count * 0.42)));
    if (snap.tb > 0 && snap.tb < count && elapsedMs >= 40000 && snap.tb < thinCeil) return false;
    // While total bucket rows are still short of the grid target, defer stagnation for the whole UX window.
    // Previous logic used uxMs-5s and few-multi branches that disabled defer after ~14–40s — stagnation then
    // killed scheduling with pool≪count (user: 6 rows @ 45s).
    if (snap.tb < count && elapsedMs < uxMs - 1500) return true;
    if (snap.len < asmFloor && elapsedMs < uxMs - 1500) return true;
    if (snap.tb >= count && snap.len >= count) return false;
    return false;
  }

  _noteTotalBuckets(tb) {
    var t = typeof tb === 'number' && !isNaN(tb) ? tb : 0;
    if (t > this._lastTbSeen) {
      this._lastTbSeen = t;
      this._lastPoolGrowthAt = Date.now();
    }
  }

  /** Picks shorter stagnation windows when the pool is far below `count` (avoids 30–90s of all-`added=0`). */
  _stagnationThresholds(tb, count) {
    var t = typeof tb === 'number' && !isNaN(tb) ? tb : 0;
    var c = count;
    if (c < 8) {
      return { minEl: STAGNATION_MIN_ELAPSED_MS_CRITICAL, noGr: STAGNATION_NO_GROWTH_MS_CRITICAL };
    }
    var ultraMax = Math.max(5, Math.floor(c * 0.16));
    if (t <= ultraMax) {
      return { minEl: STAGNATION_MIN_ELAPSED_MS_ULTRA, noGr: STAGNATION_NO_GROWTH_MS_ULTRA };
    }
    var critMax = Math.max(10, Math.floor(c * 0.28));
    if (t <= critMax) {
      return { minEl: STAGNATION_MIN_ELAPSED_MS_CRITICAL, noGr: STAGNATION_NO_GROWTH_MS_CRITICAL };
    }
    var thinFloor = Math.max(14, Math.floor(c * 0.36));
    if (t < thinFloor) {
      return { minEl: STAGNATION_MIN_ELAPSED_MS_THIN, noGr: STAGNATION_NO_GROWTH_MS_THIN };
    }
    return { minEl: STAGNATION_MIN_ELAPSED_MS, noGr: STAGNATION_NO_GROWTH_MS };
  }

  /** @returns {boolean} true when pool row count stays below target and has not increased for the stagnation window */
  _stagnationTimeExceeded(snap, count) {
    if (!snap || count == null) return false;
    this._noteTotalBuckets(snap.tb);
    var now = Date.now();
    if (this._lastTbSeen >= count) return false;
    var th = this._stagnationThresholds(snap.tb, count);
    if (now - this._searchT0 < th.minEl) return false;
    if (now - this._lastPoolGrowthAt < th.noGr) return false;
    this._stoppedAtStagnation = true;
    return true;
  }

  bulkPastSaturationWall(ctx) {
    var bulkRecallMode = ctx.bulkRecallMode;
    var singleArchive = ctx.singleArchive;
    var peekAssemblyState = ctx.peekAssemblyState;
    if (!bulkRecallMode || singleArchive) return false;
    if (this._bulkSaturationT0 === null) return false;
    var elapsed = Date.now() - this._bulkSaturationT0;
    if (elapsed >= BULK_SATURATION_ABSOLUTE_MS) return true;
    if (elapsed < BULK_SATURATION_SOFT_MS) return false;
    var s = peekAssemblyState();
    return s.sat;
  }

  /**
   * @param {object} ctx — relaxMultiFill, desperateMode, singleArchive, bulkRecallMode, count,
   *   peekAssemblyState, assembleResults, resultsSatisfied, allSourcesHaveHadAttempt, markAssemblyCacheDirty,
   *   wideMultiTightOrchestration (optional) — section 9–56 or few-multi 3–8 × all archives: thin-pool stagnation
   *   used to stop all-[] spam, but 8–16s windows also cut off legitimate slow fills (user: pool 12 @ 60s).
   */
  allowMoreApiWork(ctx) {
    var now = Date.now();
    if (now >= this._allowWorkAbsoluteEnd) {
      this._stoppedAtFuse = true;
      return false;
    }
    if (now >= this._uxHardEnd) {
      this._stoppedAtUxWall = true;
      this._stoppedAtFuse = true;
      return false;
    }
    var elapsed = now - this._searchT0;
    var bulkWall = this.bulkPastSaturationWall({
      bulkRecallMode: ctx.bulkRecallMode,
      singleArchive: ctx.singleArchive,
      peekAssemblyState: ctx.peekAssemblyState,
    });
    if (bulkWall) {
      return false;
    }
    var inLateFuse = ctx.relaxMultiFill || ctx.desperateMode || this.lateSaturationPhase;
    var singleArchive = ctx.singleArchive;
    // Multi-archive late fuse adds 600s; single-archive `_lateCompletionFuseMs` is already small (60–120s).
    var fuseEnd = inLateFuse ? this._completionFuseLateEnd : this._completionFuseEarlyEnd;
    var bulkRecallMode = ctx.bulkRecallMode;
    var count = ctx.count;
    var peekAssemblyState = ctx.peekAssemblyState;
    var assembleResults = ctx.assembleResults;
    var resultsSatisfied = ctx.resultsSatisfied;
    var allSourcesHaveHadAttempt = ctx.allSourcesHaveHadAttempt;
    var markAssemblyCacheDirty = ctx.markAssemblyCacheDirty;

    var snap0 = peekAssemblyState();
    this._trackAssembledLenProgress(snap0, now);
    if (!inLateFuse && this._assemblyPlateauWhenPoolFillsGrid(snap0, count, elapsed, bulkRecallMode)) {
      return false;
    }
    // Balanced “good enough” stop: once the grid is satisfied and the pool is comfortably deep,
    // stop scheduling additional API work rather than chasing every last archive/term.
    // Thresholds scale with theme count (N) and bulk/section modes.
    if (!ctx.singleArchive && snap0 && snap0.sat) {
      var c = count;
      var nThemes = this._N;
      var deepEnough = snap0.tb >= Math.max(c * 2, c + 48);
      var satDeepStopMs = ctx.sectionQuick && !ctx.bulkRecallMode ? 28000 : 45000;
      if (!ctx.bulkRecallMode && ctx.fewMultiWide && nThemes >= 3 && nThemes <= 8) {
        satDeepStopMs = 52000;
        deepEnough = snap0.tb >= Math.max(c * 2, c + 56);
      }
      if (!ctx.bulkRecallMode && nThemes >= 9 && deepEnough && elapsed > satDeepStopMs) return false;
      if (ctx.bulkRecallMode && nThemes > 56 && snap0.tb >= Math.max(c * 3, c + 160) && elapsed > 60000) return false;
    }
    if (!inLateFuse && this._sectionQuickPartialEnough(ctx, snap0, count, elapsed)) {
      return false;
    }
    if (!inLateFuse && this._diversityChaseTimeExceeded(snap0, count, !!((ctx.sectionQuick || ctx.fewMultiWide) && !ctx.bulkRecallMode))) {
      return false;
    }
    // If we're diversity-short but there is no remaining source that could introduce a new record-source bucket,
    // stop chasing diversity — more queries will not improve satisfaction.
    if (!inLateFuse && !ctx.singleArchive && snap0 && snap0.len >= count && snap0.tb >= count && !snap0.sat) {
      var hps = typeof ctx.hasPotentialNewSource === 'function' ? ctx.hasPotentialNewSource : null;
      var noSrcCap = (ctx.sectionQuick || ctx.fewMultiWide) && !ctx.bulkRecallMode ? 32000 : 60000;
      if (hps && hps() === false && elapsed >= noSrcCap) {
        this._stoppedAtNoPotentialNewSource = true;
        return false;
      }
    }
    var wideTight = !!ctx.wideMultiTightOrchestration;
    var awaitingFirstWave = !singleArchive && !bulkRecallMode && wideTight && !allSourcesHaveHadAttempt();
    // wideMultiTightOrchestration used to suppress stagnation while tb<count to avoid cutting off
    // legitimate slow fills. But when the pool is *critically thin* and not growing, we must stop
    // rather than spinning for minutes (user reports: 1000s+ at pool≈10).
    var criticalThin = snap0 && count != null && snap0.tb <= Math.max(10, Math.floor(count * 0.28));
    var beyondGrace = elapsed >= 20000;
    var stagnationOk =
      !((wideTight && snap0.tb < count) && !(criticalThin && beyondGrace)) && this._stagnationTimeExceeded(snap0, count);
    if (awaitingFirstWave) stagnationOk = false;
    if (this._wideMultiTightDeferStagnation(ctx, snap0, count, elapsed)) {
      stagnationOk = false;
      // _stagnationTimeExceeded sets this when it returns true; defer means we are not stopping the run for stagnation.
      this._stoppedAtStagnation = false;
    }
    if (!inLateFuse && stagnationOk) {
      return false;
    }

    if (!singleArchive && bulkRecallMode) {
      if (!allSourcesHaveHadAttempt()) {
        markAssemblyCacheDirty();
        var axBulkEarly = assembleResults(count);
        if (axBulkEarly.length >= count && resultsSatisfied(axBulkEarly)) {
          return false;
        }
        if (now >= fuseEnd) {
          this._bumpCompletionFuse300k();
        }
        return true;
      }
      var snB = peekAssemblyState();
      if (snB.len < count || snB.tb < count) {
        if (now >= fuseEnd) {
          this._bumpCompletionFuse300k();
        }
        return true;
      }
      markAssemblyCacheDirty();
      var axBulk = assembleResults(count);
      if (axBulk.length >= count && resultsSatisfied(axBulk)) return false;
      if (now >= fuseEnd) {
        this._bumpCompletionFuse300k();
      }
      return true;
    }

    var snap = peekAssemblyState();

    // Small-N multi-archive: when the grid is already full and satisfied, do not keep chasing
    // diversity / never-attempted sources for minutes — end the run.
    if (!singleArchive && !bulkRecallMode && this._N <= 3 && snap.tb >= count && snap.len >= count && snap.sat) {
      return false;
    }

    if (!singleArchive && !allSourcesHaveHadAttempt()) {
      if (now >= fuseEnd) {
        this._bumpCompletionFuse300k();
      }
      return true;
    }

    var tightFewThemesMulti = !bulkRecallMode && !singleArchive && this._N <= 3;

    if (snap.tb < count || snap.len < count) {
      if (now >= fuseEnd) {
        if (singleArchive || tightFewThemesMulti) {
          this._stoppedAtFuse = true;
          return false;
        }
        // Section + few-multi-wide: do not treat early fuse expiry as permission to quit with a sparse grid — bump
        // (clamped to UX wall) until satisfaction or the hard UX deadline. Previous behaviour stopped at ~2–3min
        // with len≪count when APIs were still catching up.
        if (ctx.wideMultiTightOrchestration && !bulkRecallMode && !inLateFuse && this._N > 3) {
          if (snap.sat && snap.len >= count) {
            this._stoppedAtFuse = true;
            return false;
          }
          this._bumpCompletionFuse300k();
          return true;
        }
        this._bumpCompletionFuse300k();
      }
      return true;
    }

    if (snap.sat) {
      return false;
    }

    if (now >= fuseEnd) {
      if (singleArchive || tightFewThemesMulti) {
        this._stoppedAtFuse = true;
        return false;
      }
      if (ctx.wideMultiTightOrchestration && !bulkRecallMode && !inLateFuse && this._N > 3) {
        if (snap.sat && snap.len >= count) {
          this._stoppedAtFuse = true;
          return false;
        }
        this._bumpCompletionFuse300k();
        return true;
      }
      this._bumpCompletionFuse300k();
    }
    return true;
  }

  /**
   * @param {object} ctx — singleArchive, bulkRecallMode, relaxMultiFill, desperateMode, peekAssemblyState, totalBuckets, count, allSourcesHaveHadAttempt,
   *   wideMultiTightOrchestration (optional)
   */
  shouldAbortTasks(ctx) {
    var nowAb0 = Date.now();
    if (nowAb0 >= this._allowWorkAbsoluteEnd) return true;
    // relaxMultiFill / desperate / late saturation (mandatory straggler): must not abort every in-flight task
    // at the UX wall — that yielded mandatoryStragglerWavesRun=0 and thin grids after ~60s.
    var _rescuePhase = !!(ctx.relaxMultiFill || ctx.desperateMode || this.lateSaturationPhase);
    if (nowAb0 >= this._uxHardEnd && !_rescuePhase) return true;
    if (this.bulkPastSaturationWall({
      bulkRecallMode: ctx.bulkRecallMode,
      singleArchive: ctx.singleArchive,
      peekAssemblyState: ctx.peekAssemblyState,
    })) {
      return true;
    }
    var peekAssemblyState = ctx.peekAssemblyState;
    var count = ctx.count;
    var nowAb = Date.now();
    var inLateFuseAb = !!(ctx.relaxMultiFill || ctx.desperateMode || this.lateSaturationPhase);
    var fuseEndAb = inLateFuseAb ? this._completionFuseLateEnd : this._completionFuseEarlyEnd;
    if (peekAssemblyState && count != null) {
      var snapDiv = peekAssemblyState();
      var elapsedAb = nowAb - this._searchT0;
      this._trackAssembledLenProgress(snapDiv, nowAb);
      if (!inLateFuseAb && this._assemblyPlateauWhenPoolFillsGrid(snapDiv, count, elapsedAb, ctx.bulkRecallMode)) return true;
      var tightFewMulti = !ctx.bulkRecallMode && !ctx.singleArchive && this._N <= 3;
      if ((ctx.singleArchive || tightFewMulti) && snapDiv && !snapDiv.sat && nowAb >= fuseEndAb) return true;
      if (!inLateFuseAb && this._sectionQuickPartialEnough(ctx, snapDiv, count, elapsedAb)) return true;
      if (!inLateFuseAb && this._diversityChaseTimeExceeded(snapDiv, count, !!((ctx.sectionQuick || ctx.fewMultiWide) && !ctx.bulkRecallMode))) return true;
      if (!inLateFuseAb && !ctx.singleArchive && snapDiv && snapDiv.len >= count && snapDiv.tb >= count && !snapDiv.sat) {
        var hps = typeof ctx.hasPotentialNewSource === 'function' ? ctx.hasPotentialNewSource : null;
        var noSrcCapAb = (ctx.sectionQuick || ctx.fewMultiWide) && !ctx.bulkRecallMode ? 32000 : 60000;
        if (hps && hps() === false && (Date.now() - this._searchT0) >= noSrcCapAb) {
          this._stoppedAtNoPotentialNewSource = true;
          return true;
        }
      }
      var wideTightAb = !!ctx.wideMultiTightOrchestration;
      var awaitingFirstWaveAb = !ctx.singleArchive && !ctx.bulkRecallMode && wideTightAb && !ctx.allSourcesHaveHadAttempt();
      var criticalThinAb = snapDiv && count != null && snapDiv.tb <= Math.max(10, Math.floor(count * 0.28));
      var beyondGraceAb = (Date.now() - this._searchT0) >= 20000;
      var stAb =
        !((wideTightAb && snapDiv.tb < count) && !(criticalThinAb && beyondGraceAb)) && this._stagnationTimeExceeded(snapDiv, count);
      if (awaitingFirstWaveAb) stAb = false;
      if (this._wideMultiTightDeferStagnation(ctx, snapDiv, count, elapsedAb)) {
        stAb = false;
        this._stoppedAtStagnation = false;
      }
      if (!inLateFuseAb && stAb) return true;
    }
    var singleArchive = ctx.singleArchive;
    var bulkRecallMode = ctx.bulkRecallMode;
    var allSourcesHaveHadAttempt = ctx.allSourcesHaveHadAttempt;
    var totalBuckets = ctx.totalBuckets;

    if (!singleArchive && !allSourcesHaveHadAttempt()) {
      if (!bulkRecallMode) return false;
      var snapAb = peekAssemblyState();
      if (!snapAb.sat || snapAb.len < count) return false;
    }
    if (totalBuckets() < count) return false;
    var snap = peekAssemblyState();
    if (snap.len < count) return false;
    if (!snap.sat) return false;
    return true;
  }
}

SearchBudget.BULK_SATURATION_SOFT_MS = BULK_SATURATION_SOFT_MS;
SearchBudget.BULK_SATURATION_ABSOLUTE_MS = BULK_SATURATION_ABSOLUTE_MS;
SearchBudget.DIVERSITY_CHASE_MAX_MS = DIVERSITY_CHASE_MAX_MS;
SearchBudget.STAGNATION_NO_GROWTH_MS = STAGNATION_NO_GROWTH_MS;
SearchBudget.STAGNATION_MIN_ELAPSED_MS = STAGNATION_MIN_ELAPSED_MS;
SearchBudget.STAGNATION_NO_GROWTH_MS_THIN = STAGNATION_NO_GROWTH_MS_THIN;
SearchBudget.STAGNATION_MIN_ELAPSED_MS_THIN = STAGNATION_MIN_ELAPSED_MS_THIN;
SearchBudget.STAGNATION_NO_GROWTH_MS_CRITICAL = STAGNATION_NO_GROWTH_MS_CRITICAL;
SearchBudget.STAGNATION_MIN_ELAPSED_MS_CRITICAL = STAGNATION_MIN_ELAPSED_MS_CRITICAL;
SearchBudget.STAGNATION_NO_GROWTH_MS_ULTRA = STAGNATION_NO_GROWTH_MS_ULTRA;
SearchBudget.STAGNATION_MIN_ELAPSED_MS_ULTRA = STAGNATION_MIN_ELAPSED_MS_ULTRA;

module.exports = { SearchBudget };
