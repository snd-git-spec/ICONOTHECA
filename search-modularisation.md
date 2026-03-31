# Search Script Modularisation — Full Recommendations

## The actual picture

The file is ~2,757 lines. The breakdown matters because the concentrations tell you where the real complexity lives and which extractions will pay off most:

| Section | Lines |
|---|---|
| Module-level code (outside doSearch) | ~438 |
| doSearch() — setup & config | ~458 |
| doSearch() — inner functions | ~852 |
| doSearch() — search phases | ~1,009 |
| **Total** | **~2,757** |

The search phases alone are 1,009 lines. The six saturation/rescue/desperate/hunt loops total ~584 lines and are the most structurally repetitive code in the file. The scaling configuration section has 177 lines of additive conditional patches spread across P1_ROUNDS, LR_ROUNDS_USE, fetchN, CONCURRENCY, P1_CAP, P1_TERMS_PER_ROUND — each variable adjusted 4–7 times. `bucketAdd()` is 155 lines that reads approximately 15 closure variables. `allowMoreApiWork()` is 58 lines that mixes clock logic, assembly checks, and bulk-vs-single branching into one function.

This is the target state the modularisation is aimed at:

```
search/
├── index.js                      ~100 lines   Entry point, phase sequencing only
├── search-config.js              ~200 lines   Pure function: params → config object  
├── relevance/
│   ├── index.js                   ~80 lines   isRelevant(), cache management
│   ├── filters.js                 ~60 lines   Pre-compiled regexes
│   └── noise-guards.js           ~145 lines   Theme-specific reject functions
├── terms/
│   └── sampler.js                ~120 lines   All term sampling, owns its state
├── pool/
│   ├── bucket-pool.js            ~190 lines   BucketPool class — all bucket mutation
│   └── assembler.js              ~130 lines   assembleResults(), resultsSatisfied()
├── orchestration/
│   ├── concurrency.js             ~60 lines   withConcurrency(), runTasksChunked()
│   ├── task-factory.js            ~90 lines   makeTask() + retry logic
│   ├── source-selector.js         ~80 lines   sourcesForTheme() etc
│   └── budget.js                 ~110 lines   Clock state, allowMoreApiWork()
├── phases/
│   ├── bootstrap.js               ~55 lines   Mandatory bootstrap pass
│   ├── lattice.js                 ~85 lines   Lattice wave loop
│   ├── vocab-sweep.js            ~115 lines   vocab + label coverage sweeps
│   ├── pass1.js                   ~90 lines   P1 rounds
│   ├── pass2.js                   ~90 lines   P2 block
│   ├── last-resort.js            ~140 lines   LR loop + lrTermsForBulkKey
│   └── saturation/
│       ├── index.js               ~60 lines   Saturation sequencing + shared wave runner
│       ├── single-archive.js      ~90 lines   Single-archive fill loop
│       ├── multi-archive.js      ~110 lines   Multi-archive fill loop
│       └── rescue.js             ~110 lines   Rescue, desperate, catch-all, hunt, straggler
└── diagnostics/
    ├── progress.js                ~65 lines   emit* functions
    ├── stats.js                   ~85 lines   timedQueryInstrumented, stats tracking
    └── result-builder.js          ~75 lines   buildSearchResult(), doneResult()
```

Total: ~2,585 lines across 24 files, but now individually readable, individually testable, and individually debuggable.

---

## The central problem: closure coupling

Every inner function in `doSearch()` currently reads variables from its closure — `singleArchive`, `primaryFetcher`, `bulkRecallMode`, `desperateMode`, `relaxMultiFill`, `HISTORICAL_THEMES`, `seen`, `buckets`, `perThemeBulkPoolDedup`, and about a dozen more. This is what makes the file impossible to split naively. If you extract `pass1.js` before solving the coupling, it just imports 25 things from the parent closure and you've moved the spaghetti without untangling it.

The solution is a single `ctx` object assembled in `index.js` at the start of `doSearch()`, passed to every phase and helper. Phases destructure only what they need. All mutable state lives in class instances on `ctx` rather than bare closure variables.

```js
// index.js
async function doSearch({ themes: keys, count, source: src, onProgress, onPartial, onGridReady, traceApi }) {
  const sourcesToQuery = resolveSourceList(src, ALL_SOURCES, SOURCE_MAP);
  const config         = buildSearchConfig({ keys, count, sourcesToQuery });
  
  const ctx = {
    keys, count, srcRaw: src,
    sourcesToQuery,
    ...config,                              // P1_ROUNDS, fetchN, CONCURRENCY etc — all immutable
    pool:     new BucketPool(config),       // owns buckets{}, seen{}, all mutation
    sampler:  new TermSampler(keys),        // owns usedTerms, bulkSysOrder
    budget:   new SearchBudget(config),     // owns clock state, allowMoreApiWork()
    stats:    new SearchStats(),            // timedQuery outcomes, fetcher rows
    progress: new ProgressEmitter({ onProgress, onPartial, onGridReady }),
  };

  if (config.bulkRecallMode) await runBulkMandatoryBootstrapPass(ctx);
  if (config.LATTICE_WAVES)  await runLatticeWaves(ctx);
  await runVocabSweep(ctx, 'preP1');
  await runLabelCoverageSweep(ctx, 'preP1');
  await runPass1(ctx);
  await runLabelCoverageSweep(ctx, 'postP1');
  await runPass2(ctx);
  await runVocabSweep(ctx, 'postP2');
  await runLabelCoverageSweep(ctx, 'postP2');
  await runLastResort(ctx);
  await runVocabSweep(ctx, 'postLR');
  await runSaturation(ctx);

  return buildSearchResult(ctx);
}
```

Each phase function then becomes readable:

```js
// phases/pass1.js
async function runPass1(ctx) {
  const { keys, P1_ROUNDS, P1_TERMS_PER_ROUND, pool, budget, sampler,
          sourcesToQuery, singleArchive, bulkRecallMode } = ctx;
  
  for (let p1 = 0; p1 < P1_ROUNDS; p1++) {
    if (pool.gridAssemblyFull()) break;
    if (!budget.allowMoreApiWork() && pool.assembledLen() >= ctx.count) break;
    
    const tasks = buildPass1Tasks(ctx, p1);
    const done  = await runTasksChunked(tasks, ctx.CONCURRENCY, ctx.P1_CHUNK_SIZE, budget);
    if (done) return true;
  }
  return false;
}
```

---

## The eight modules in priority order

### 1. `relevance/` — extract first

`isRelevant()`, the three noise guard functions, `ANCHOR_GENERIC`, `TERM_WORD_MIN5_SKIP`, and all the pre-compiled regexes are already almost self-contained. They have no dependencies on search state. They are the single most important thing to test in isolation because if `isRelevant()` breaks — or is silently wrong — every search in every profile returns garbage without any error.

**`relevance/filters.js`** — just the compiled regexes:
```js
'use strict';
exports.BAD_TITLE_RE      = /\bphoto by\b|studio photograph|.../i;
exports.BAD_TITLE_START_RE = /^(portrait of|view of|...)/i;
exports.BAD_CLASS_RE      = /horology|· arms and armor|.../i;
exports.BAD_MEDIUM_RE     = /yellow glaze|celadon|.../i;
exports.BAD_URL_RE        = /thumbnail|_s\.jpg|.../i;
exports.ANATOMY_RE        = /\b(muscle|écorché|...)\b/i;
```

**`relevance/noise-guards.js`** — the three theme-specific functions:
```js
exports.astrologyNoiseReject    = function(text) { ... };
exports.churchOfSatanNoiseReject = function(text) { ... };
exports.alchemyNoiseReject      = function(text) { ... };
```

**`relevance/index.js`** — the matching logic:
```js
const { ANCHOR_GENERIC, TERM_WORD_MIN5_SKIP, OCEANIA_TERM_LEN4 } = require('./constants');
const guards = require('./noise-guards');
const _mustMatchCache = {};
const _anchorCache = {};

exports.isRelevant = function(w, themeKey) { ... };
exports.getMustMatchRe = function(themeKey) { ... };
exports.getAnchorRe   = function(themeKey) { ... };
```

Write tests before touching anything else. A test file with 50 known-good and known-bad (title, description, artist, medium) tuples for each theme will catch regressions immediately and validate the bottlenecks identified in the analysis — particularly whether `ANCHOR_GENERIC` is blocking too many culturally significant terms.

---

### 2. `search-config.js` — extract second, and write tests for it

This is where all the brittleness lives. Currently `P1_ROUNDS` alone is adjusted seven separate times with conditional additions. `LR_ROUNDS_USE` is adjusted seven times. `fetchN`, `CONCURRENCY`, `P1_CAP`, `P1_TERMS_PER_ROUND`, `bucketCapPerSource` each have 4–6 additive patches that interact with each other.

Extracting them into a pure function means every combination of inputs (N, count, singleArchive, bulkRecallMode, ultraFocus, microFocus) can be tested without an API call.

```js
// search-config.js
'use strict';

function buildSearchConfig({ keys, count, sourcesToQuery }) {
  const N            = keys.length;
  const singleArchive = sourcesToQuery.length === 1;
  const ultraFocus    = N === 1;
  const microFocus    = N <= 2;
  const veryFewThemes = N <= 3;
  const fewThemes     = N <= 8;
  const bulkRecallMode = !singleArchive && N > 8;

  // All the calculations in one place, returned as a plain object
  const perTheme = Math.ceil(count / Math.max(N, 1)) + 4;
  const perSource = Math.max(perTheme + 4, 8);
  // ... all 177 lines of additive patches ...

  return {
    N, singleArchive, ultraFocus, microFocus, veryFewThemes, fewThemes, bulkRecallMode,
    perTheme, perSource, fetchN, fetchN_P1, bucketCapPerSource,
    CONCURRENCY, P1_ROUNDS, P1_TERMS_PER_ROUND, P1_CAP, P1_PASS_CAP,
    LR_ROUNDS, LR_ROUNDS_USE, LR_CAP, WIKI_CAP, wikiTimedQueryCap,
    SRCS_PER_THEME, P2_ENABLED, LATTICE_WAVES, maxTotal,
    _softBudgetMs, _hardBudgetMs,
  };
}

module.exports = { buildSearchConfig };
```

A test file here is not optional — it's the only way to verify that the N=1 `p1SkipRel` bug and the `minDistinctSourcesForGrid` issue identified in the analysis are actually fixed when you apply the fixes:

```js
// test/search-config.test.js
const { buildSearchConfig } = require('../search-config');

test('N=1 all sources: ultraFocus is true, p1SkipRel should skip relevance', () => {
  const config = buildSearchConfig({ keys: ['west_african'], count: 24, sourcesToQuery: allSources });
  expect(config.ultraFocus).toBe(true);
  expect(config.singleArchive).toBe(false);
  // These are the values that drive p1SkipRel = !singleArchive || ultraFocus
  // Verify the fix is in place
});

test('N=84 all sources: CONCURRENCY and P1_ROUNDS scale down correctly', () => { ... });
test('N=1 single archive: singleArchive is true, ultraFocus is true', () => { ... });
test('count=48 bulk mode: LR_ROUNDS_USE reaches minimum 18', () => { ... });
```

---

### 3. `terms/sampler.js` — extract third

`randTerm()`, `bulkTermPick()`, `bulkFillTermPick()`, `initBulkSystematicTerms()`, `nextBulkSystematicTerm()`, `lrTermsForBulkKey()` and their state (`usedTerms`, `bulkSysOrder`, `bulkSysIdx`) currently live partly at module level and partly as inner closures. They have no dependencies on bucket state or API logic.

Wrap them in a class so state is per-search, not shared across concurrent searches:

```js
// terms/sampler.js
class TermSampler {
  constructor(keys) {
    this._usedTerms   = {};
    this._bulkSysOrder = {};
    this._bulkSysIdx   = {};
    this._initBulkSystematicTerms(keys);
  }
  randTerm(k)                    { ... }
  bulkTermPick(k, p1Idx, tprIdx) { ... }
  bulkFillTermPick(k, roundIx)   { ... }
  lrTermsForBulkKey(k, lr)       { ... }
  _initBulkSystematicTerms(keys) { ... }
  _nextBulkSystematicTerm(k)     { ... }
}
module.exports = { TermSampler };
```

Low risk. Only touches term selection, not bucket or API logic.

---

### 4. `orchestration/concurrency.js` — extract fourth

`withConcurrency()` and `runTasksChunked()` are already nearly pure. They only need a `shouldStop` callback. No knowledge of buckets, terms, or search state.

```js
// orchestration/concurrency.js
async function withConcurrency(tasks, limit, shouldStop) { ... }

async function runTasksChunked(taskFns, concurrency, chunkSize, budget, pool, count) {
  for (let c = 0; c < taskFns.length; c += chunkSize) {
    if (!budget.allowMoreApiWork() && pool.assembledLen() >= count) return false;
    await withConcurrency(taskFns.slice(c, c + chunkSize), concurrency, () => budget.shouldAbort());
    if (pool.emitPartialIfBetter()) return true;
  }
  return false;
}

module.exports = { withConcurrency, runTasksChunked };
```

---

### 5. `orchestration/budget.js` — extract fifth

The budget and clock logic is currently scattered. `_hardUntil`, `_softUntil`, `_completionFuseEarlyEnd`, `_completionFuseLateEnd`, `_allowWorkAbsoluteEnd`, `_lateSaturationPhase`, `_stoppedAtFuse`, `_hardBudgetExtended` are all bare variables. `allowMoreApiWork()` is 58 lines mixing time checks, assembly state checks, and bulk-vs-single branching. `shouldAbortTasks()` reads from both.

```js
// orchestration/budget.js
class SearchBudget {
  constructor({ singleArchive, bulkRecallMode, count, _softBudgetMs, _hardBudgetMs }) {
    const t0 = Date.now();
    this._t0                     = t0;
    this._hardUntil              = t0 + _hardBudgetMs;
    this._softUntil              = t0 + _softBudgetMs;
    this._completionFuseEarlyEnd = t0 + 1200000;
    this._completionFuseLateEnd  = t0 + 1800000;
    this._allowWorkAbsoluteEnd   = t0 + 14400000;
    this._singleArchive          = singleArchive;
    this._bulkRecallMode         = bulkRecallMode;
    this._lateSaturationPhase    = false;
    this._stoppedAtFuse          = false;
  }
  allowMoreApiWork(pool, fetcherTracker) { ... }  // all clock + assembly logic here
  shouldAbort(pool)                      { ... }
  extendForSaturation(extraMs)           { ... }
  enterLateSaturation()                  { this._lateSaturationPhase = true; }
  exitLateSaturation()                   { this._lateSaturationPhase = false; }
  elapsedMs()                            { return Date.now() - this._t0; }
  stoppedAtFuse()                        { return this._stoppedAtFuse; }
}
module.exports = { SearchBudget };
```

Nothing else should call `Date.now()` directly — all timing goes through `budget`.

---

### 6. `pool/bucket-pool.js` — extract sixth (hardest)

`bucketAdd()` is 155 lines that reads approximately 15 closure variables. It is the most important extraction and the most dangerous because it touches the correctness of every search. `BucketPool` should own all mutable state that `bucketAdd()` currently reads from the closure.

The class interface:

```js
// pool/bucket-pool.js
class BucketPool {
  constructor({ singleArchive, primaryFetcher, bulkRecallMode, perThemeBulkPoolDedup,
                HISTORICAL_THEMES, isRelevant, filters, config }) {
    this._buckets   = {};
    this._seen      = {};
    this._poolStats = { duplicateRejectUrl: 0, duplicateRejectGlobal: 0, duplicateRejectIaDedup: 0 };
    this._assemblyCacheDirty = true;
    // Store immutable config needed by bucketAdd
    this._singleArchive      = singleArchive;
    this._primaryFetcher     = primaryFetcher;
    this._bulkRecallMode     = bulkRecallMode;
    // Mutable flags — set by saturation phases
    this.relaxMultiFill  = false;
    this.desperateMode   = false;
  }

  // Core mutation
  add(w, themeKey, term, skipRelevance)  { /* current bucketAdd logic */ }

  // Reads
  total()                                { /* totalBuckets() */ }
  themeCount(k)                          { /* current themeCount() */ }
  distinctSources()                      { /* distinctSourcesInBuckets() */ }
  getBuckets()                           { return this._buckets; }
  getPoolStats()                         { return this._poolStats; }

  // Dirty flag — phases set this before re-running assembly
  markDirty()                            { this._assemblyCacheDirty = true; }
  isDirty()                              { return this._assemblyCacheDirty; }
  markClean()                            { this._assemblyCacheDirty = false; }

  // Cap management — saturation phases clear these before each wave
  clearSourceCaps()                      { Object.keys(this._seen).forEach(k => { if (k[0]==='_' && k[1]==='c') delete this._seen[k]; }); }
  clearSubjectCaps()                     { Object.keys(this._seen).forEach(k => { if (k.startsWith('s1::') || k.startsWith('s2::')) delete this._seen[k]; }); }
  clearArtistCaps()                      { Object.keys(this._seen).forEach(k => { if (k.startsWith('ar::')) delete this._seen[k]; }); }
}
```

**The multi-archive fast path and single-archive full path in `bucketAdd()` should become two separate private methods**, `_addMultiArchive()` and `_addSingleArchive()`, with the public `add()` dispatching between them. This alone makes `bucketAdd()` readable.

The key risk here: `desperateMode` and `relaxMultiFill` are flags set by saturation phases that change `bucketAdd()` behaviour mid-search. In the extracted version these become properties on `BucketPool` that saturation phases set directly (`pool.relaxMultiFill = true`). This is slightly less clean than pure injection, but it matches how they work today and avoids threading them through every task callback.

---

### 7. `pool/assembler.js` — extract alongside bucket-pool

`assembleResults()`, `resultsSatisfied()`, `minDistinctSourcesForGrid()`, `peekAssemblyState()`, `gridAssemblyFull()`, `assembledShortOfCount()`, `emitPartialIfBetter()`, and `frozenGrid` logically belong with the pool but are read-heavy rather than write-heavy. They can live as a separate class that takes `BucketPool` as a dependency, keeping mutation and assembly clearly separated.

```js
// pool/assembler.js
class PoolAssembler {
  constructor(pool, config, progress) {
    this._pool     = pool;
    this._config   = config;
    this._progress = progress;
    this._frozenGrid      = null;
    this._lastPartialLen  = 0;
    this._gridReadyEmitted = false;
    this._asmCache = { tb: -1, len: 0, sat: false };
  }

  assembleResults(n)           { ... }
  resultsSatisfied(out)        { ... }
  minDistinctSourcesForGrid()  { ... }
  peekAssemblyState()          { ... }
  gridAssemblyFull()           { ... }
  assembledShortOfCount()      { ... }
  assembledLen()               { return this.peekAssemblyState().len; }
  emitPartialIfBetter()        { ... }
  frozenGrid()                 { return this._frozenGrid; }
}
```

---

### 8. `diagnostics/` — extract last

`buildSearchResult()` is 65 lines constructing a diagnostic payload that has no business being inside a 2,757-line function. `timedQueryInstrumented()` is 38 lines wrapping API calls with stats tracking. `emitQueryStart()` and `emitProgress()` are 30 lines of progress event firing.

```js
// diagnostics/result-builder.js
function buildSearchResult({ ctx, pool, assembler, budget, stats, fetcherTracker }) {
  const allResults = assembler.frozenGrid()?.length >= ctx.count
    ? assembler.frozenGrid()
    : assembler.assembleResults(ctx.count);
  // ... construct and return the full diagnostic object
}

// diagnostics/stats.js  
class SearchStats {
  constructor() {
    this.timedQueryCalls    = 0;
    this.timedQueryNonEmpty = 0;
    this.timedQueryTimeouts = 0;
    this.timedQueryErrors   = 0;
    this.timedQueryEmpty    = 0;
    this.fetcherRowsAccepted  = Object.create(null);
    this.fetcherQueryStats    = Object.create(null);
  }
  // Wraps a timedQuery call and records outcomes
  async instrumentedQuery(fn, args, capMs, wallMs) { ... }
  bumpFetcherStat(fnName, kind)                    { ... }
}
```

---

### 9. `phases/saturation/` — the most important structural decision

The six saturation loops (single-archive fill, multi-archive fill, rescue, desperate escalation, final catch-all, last resort hunt) are 584 lines that all do the same thing: build a list of `makeTask()` calls, run them through `runTasksChunked()`, call `emitPartialIfBetter()`, loop until `assembledShortOfCount()` is false or the budget is exhausted. The differences between them are:

1. Which condition triggers them
2. Whether `relaxMultiFill` and `desperateMode` are set
3. How many terms per theme they fire
4. Whether they use `sourcesForTheme` or `sourcesForThemeZeroBucketFirst`
5. What `fillN` and `fillCap` values they use

This pattern deserves a shared `runSaturationWave()` function that accepts an options object, with the individual loops reduced to calling it with different parameters:

```js
// phases/saturation/index.js
async function runSaturationWave(ctx, opts) {
  const { pool, budget, sampler, stats, progress } = ctx;
  const {
    termPicker   = (k, i) => sampler.bulkFillTermPick(k, i),
    sourcePicker = (k) => ctx.sourcesForTheme(k),
    termsPerTheme, fillN, fillCap, skipRelevance = true,
    setRelax = true, setDesperate = false,
  } = opts;

  if (setRelax)    pool.relaxMultiFill = true;
  if (setDesperate) pool.desperateMode = true;
  try {
    let wave = 0;
    while (budget.allowMoreApiWork(pool) && pool.assembledShortOfCount()) {
      wave++;
      pool.clearSourceCaps();
      pool.clearSubjectCaps();
      if (setDesperate) pool.clearArtistCaps();
      const tasks = buildWaveTasks(ctx, { termPicker, sourcePicker, termsPerTheme, fillN, fillCap, skipRelevance, wave });
      const done = await runTasksChunked(tasks, ctx.CONCURRENCY, 24, budget, pool, ctx.count);
      if (done) return true;
    }
  } finally {
    if (setRelax)    pool.relaxMultiFill = false;
    if (setDesperate) pool.desperateMode = false;
  }
  return false;
}

// Then the individual loops become:
async function runSingleArchiveSaturation(ctx) {
  return runSaturationWave(ctx, {
    termsPerTheme: (gap, N) => Math.min(32, Math.max(1, Math.ceil(gap / Math.max(N, 1)))),
    fillN:    (fetchN, count) => Math.min(500, fetchN * 6 + count * 2),
    fillCap:  (LR_CAP) => Math.max(12000, LR_CAP),
    setRelax: true, setDesperate: false,
  });
}

async function runDesperateEscalation(ctx) {
  return runSaturationWave(ctx, {
    termsPerTheme: (gap, N) => Math.min(32, Math.max(3, Math.ceil(gap / Math.max(N, 1)) + 3)),
    fillN:    (fetchN, count) => Math.min(520, fetchN * 12 + count * 6),
    fillCap:  (LR_CAP) => Math.max(16000, LR_CAP),
    setRelax: true, setDesperate: true,
  });
}
```

This reduces the six loops from ~584 lines to roughly 150 lines of loop bodies plus a shared 80-line `runSaturationWave()`, and makes the differences between them immediately visible rather than buried in nested conditionals.

---

## Migration order

Do not extract phases before pool and budget are clean. If you do, each phase file imports 25 things from the parent closure and you have moved the spaghetti without untangling it.

**Step 1 — `relevance/`**
Write tests first. Extract filters, noise guards, isRelevant. Near-zero risk.

**Step 2 — `search-config.js`**
Write tests first. Extract all scaling maths into a pure function. Medium risk — easy to miss a variable. The tests will catch it.

**Step 3 — `terms/sampler.js`**
Wrap term state in `TermSampler`. No bucket or API dependencies. Low risk.

**Step 4 — `orchestration/concurrency.js`**
Extract `withConcurrency` and `runTasksChunked`. Already nearly pure. Low risk.

**Step 5 — `orchestration/budget.js`**
Extract `SearchBudget`. Clock logic is load-bearing — test the fuse extension and saturation-phase entry/exit carefully. Medium risk.

**Step 6 — `pool/bucket-pool.js`**
Extract `BucketPool`. This is the hardest step. Split `bucketAdd()` into `_addMultiArchive()` and `_addSingleArchive()` first while it is still inline — making it readable in place will reveal assumptions before you move it. High risk — test before continuing.

**Step 7 — `pool/assembler.js`**
Extract `PoolAssembler`. Depends on `BucketPool` being clean. Medium risk.

**Step 8 — `orchestration/task-factory.js` and `source-selector.js`**
Extract `makeTask()` and `sourcesForTheme()`. Low risk at this point — they just need `ctx`.

**Step 9 — `phases/` one at a time**
Start with `bootstrap.js` (smallest). Then `lattice.js`, `vocab-sweep.js`. Then `pass1.js` and `pass2.js`. Then `last-resort.js`. Then `saturation/` last — it depends on everything else being clean.

**Step 10 — `diagnostics/`**
Lowest urgency. Extract last once everything else is stable.

---

## What not to do

**Don't let phases call each other.** `index.js` decides sequencing. If `pass2.js` needs to know something about pass 1's outcome, it reads it from `pool` or `budget`, not from `pass1.js`. Phases calling phases recreates the control flow tangle in a different shape.

**Don't leave mutable state as module-level variables.** `usedTerms`, `bulkSysOrder`, `_mustMatchCache`, `_anchorCache` are currently module-level. In the extracted version they live inside class instances. Module-level state means two concurrent `doSearch()` calls share state — a bug that is very hard to reproduce and diagnose.

**Don't extract `search-config.js` without tests.** The 177 lines of additive patches are where regressions will hide. A wrong `P1_ROUNDS` for a particular `N`/`count` combination produces a search that runs for the right amount of time but returns the wrong number of results. Without tests you will not know which commit broke it.

**Don't trust `peekAssemblyState()` cache for loop exit conditions in saturation phases.** The current code already documents this — stale cache exits loops at 4/48. After extraction, saturation phases should call `pool.assembledShortOfCount()` (which forces a fresh assembly) for their while conditions, not the cached `peekAssemblyState().len`.

**Don't split `saturation.js` into six separate files.** The six loops are variations on one pattern. Six files would make the shared structure invisible. One `index.js` with a shared `runSaturationWave()` and three files for the three meaningfully different profiles (single-archive, multi-archive, rescue/desperate) is the right shape.
