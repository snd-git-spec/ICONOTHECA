# Iconothica search pipeline — exact process reference

This document describes **what actually runs** when a search executes in this repo: HTTP entry points, phase order, gating conditions, and where each behavior lives in code. It is derived from `src/search/index.js` and the modules under `src/search/phases/`.

---

## 1. Entry points

| Path | Handler | Behaviour |
|------|---------|-----------|
| `GET /api/search` | `server.js` → `handleSearch` | Parses query (`themes`, `count`, `source`, optional `exclude` URL fingerprints), calls `doSearch`, returns JSON when finished. |
| `GET /api/search/stream` | `server.js` → `handleSearchStream` | Same `doSearch`, but with `onProgress` so the server can emit SSE events (`query` start/done, etc.) while work runs. |

Search implementation: **`doSearch`** in `src/search/index.js` (required via `getSearch()` from `server.js`).

---

## 2. `doSearch` inputs and global setup

**Inputs**

- `themes`: array of theme **keys** (must match `src/config/themes.js`).
- `count`: grid size, clamped to **1–96** (default 24 if invalid).
- `source` / `srcRaw`: `all` or comma-separated slugs (`met`, `wikimedia`, …) mapped in `SOURCE_MAP` inside `doSearch`.
- Optional: `onProgress`, `onPartial`, `onGridReady`, `traceApi`, `recentUrlKeys` (session dedup).

**Immediate steps (in order)**

1. **Term sampler** — `TermSampler` for `bulkTermPick` / `randTerm` / systematic terms per theme.
2. **Noise-guard stats** reset.
3. **`runSalt`** — random 32-bit value; feeds `effectiveQueryTerm` so concurrent fetchers often jitter query strings.
4. **`recentUrlKeys`** — optional `Set` of URL fingerprints; rows matching these are rejected in `BucketPool.add`.
5. **API debug sink** — `setApiDebugSink`: on 429/403 from known hosts, sets **fetcher cooldowns** (`fetcherCooldownUntil`) so scheduling can back off.
6. **`ALL_SOURCES`** — list of fetcher functions (Met, Wikimedia, DPLA, …), **shuffled**, then **reordered** so `FAST_SOURCE_ORDER` APIs are tried first in the combined list.
7. **`sourcesToQuery`** — either full list (`all`) or subset from `SOURCE_MAP`.
8. **`singleArchive`** — `sourcesToQuery.length === 1`.
9. **`SearchBudget`** — wall-clock soft/hard segments, completion fuse ends, stagnation/diversity state (see §7).
10. **`buildSearchConfig(...)`** — pure tuning: concurrency, P1/LR rounds, caps, `maxTotal`, flags like `sectionQuick`, `bulkRecallMode` (see §4).
11. **`BucketPool`** — holds `buckets` by **record source label** (e.g. “Metropolitan Museum”), dedup keys, caps; `bucketAdd` → `pool.add`.
12. **`PoolAssembler`** — `assembleResults(n)`, `resultsSatisfied`, `peekAssemblyState`, `gridAssemblyFull`, `minDistinctSourcesForGrid`.
13. **`createMakeTask`** — factory for each HTTP task (timeout, dry-streak skip, `bucketAdd`).
14. **`createSearchProgress`** — `emitQueryStart` / `emitProgress` for SSE/UI.
15. **`createThemeSourceRing`** + **`sourcesForTheme`** — per-theme rotation of which fetchers run; includes fast-first staging and section-quick thinning of sources for starved themes.

**Parallel background work (started before phase chain)**

- **Wikimedia category fetches** — For each selected theme that has entries in `WIKIMEDIA_CATEGORIES`, queues `fetchWikimediaCategory` tasks into `catFetches`. They run under `withConcurrency` with a concurrency that depends on theme count / `sectionQuick` / `fewThemes`. Each settled fetch **merges into the pool immediately** via `withConcurrency`’s per-task callback (parallel with P1/P2/LR); `await catResultsPromise` only waits for stragglers before post-cat saturation.

---

## 3. One “query task” end-to-end

Every phase that calls `makeTask(fetcher, themeKey, term, capMs, skipRel, rowN)` ends up doing the same core sequence (`src/search/orchestration/task-factory.js`):

1. **Dry-streak gate** — For “tight” profiles (`sectionQuick`, few-multi-wide, bulk wide), if `fetcherConsecutiveDryAdds[fetcher] >= cap`, the task may **skip HTTP** (still `afterTask` / progress with `added=0`) and optionally set `fetcherScheduleOmit` for that fetcher until it accepts rows again.
2. **`emitQueryStart`** — progress / audit.
3. **`timedQueryInstrumented(fetcher, args, capMs)`** — wraps the real fetcher:
   - Applies **per-fetcher wall ceilings** (bulk vs section-quick vs wiki vs IA/Openverse/Harvard/BHL, etc.) in `doSearch`.
   - On timeout/error: returns `[]`, increments stats, marks fetcher attempted.
4. **Bulk empty retries** — Only when `bulkRecallMode && !singleArchive`: up to three delayed **re-queries** with longer caps if the first response was empty.
5. For each row: **`bucketAdd(row, themeKey, apiTerm, skipRel, fetcher)`** → **`BucketPool.add`**:
   - Single-archive vs multi-archive paths differ (caps, dedup).
   - **Common filters**: date fence (unless relax/desperate), `BAD_TITLE_*`, `BAD_CLASS_*`, anatomy, theme-specific noise (e.g. Slavic/Norse guards).
   - **Relevance**: `passesMultiArchiveRelevance` / `isRelevant` / `skipRelGlossaryBridgeRescue` depending on `skipRelevance` and `bulkRecallMode`.
   - **Dedup**: URL fingerprint, global session dedup, Europeana/Wellcome title dedup, IA id dedup, etc.
6. **`afterTask`** — updates theme/fetcher attempt and accept stats.
7. **`emitProgress`** — `added`, `total` bucket rows, source counts.

**Query string note:** `effectiveQueryTerm(themeKey, baseTerm, fetcherName, runSalt)` may replace the base term with another term from the theme’s expanded pool (~38% of the time) so parallel museums do not all hit identical strings.

---

## 4. Search profiles (`buildSearchConfig`)

Implemented in **`src/search/search-config.js`**. Flags drive almost all numeric tuning.

| Flag | Condition (simplified) | Role |
|------|----------------------|------|
| `singleArchive` | One fetcher in `sourcesToQuery` | Single-museum behaviour, different caps and assembly assumptions. |
| `microFocus` | `N <= 2` themes | Large per-theme vocabulary, high concurrency, special P1/LR shapes. |
| `ultraFocus` | `N === 1` | Strongest single-theme tuning. |
| `fewThemes` | `N <= 8` | “Few themes” multi-archive. |
| `veryFewThemes` | `N <= 3` | Tighter sub-case. |
| `sectionQuick` | Multi-archive, **9 ≤ N ≤ 56** | Whole-section picks; aggressive wall-time tuning, capped `maxTotal`, shorter diversity chase (see budget). |
| `bulkRecallMode` | Multi-archive, **N > 56** | Catalogue-scale; lattice waves, vocab sweeps, deeper LR, bulk empty retries. |
| `fewMultiWide` | **3 ≤ N ≤ 8** multi-archive | Same “wide multi” orchestration family as section-quick for scheduling discipline. |
| `wideMultiTightOrchestration` | `sectionQuick \|\| fewMultiWide` | Used for budget/saturation “tight” behaviour. |

Important derived numbers (non-exhaustive): `CONCURRENCY`, `P1_ROUNDS`, `P1_TERMS_PER_ROUND`, `P1_CAP`, `P1_PASS_CAP`, `LR_CAP`, `LR_ROUNDS_USE`, `fetchN`, `fetchN_P1`, `maxTotal`, `wikiTimedQueryCap`, `SRCS_PER_THEME`, `LATTICE_WAVES` (non-zero only for bulk multi-archive).

---

## 5. Phase order (exact sequence in `doSearch`)

The main pipeline is **linear**. Each phase returns a boolean “early exit → `doneResult()`” or runs to completion. Wikimedia **categories** merge in the middle as described below.

```mermaid
flowchart TD
  subgraph setup [Setup]
    A[doSearch: pool, assembler, makeTask, budget, cat queue started]
  end
  subgraph phases [Phases in order]
    B[runBulkMandatoryBootstrapPass]
    C[runLatticeWaves]
    D[runBulkVocabFileSweep preP1 - bulk only N<=14]
    E[runBulkLabelCoverageSweep preP1 - bulk, not huge N]
    F[runPass1Rounds P1]
    G[runBulkLabelCoverageSweep postP1]
    H[runPass2Section P2]
    I[runBulkVocab postP2 / label postP2 - bulk]
    J[runLastResortRounds LR]
    K[runBulkVocab postLR / postLRdeep + label - bulk]
    L[runSaturationPreCatPhases]
    M[await catResultsPromise merge categories]
    N[runSaturationPostCatPhases]
    O[runMandatoryStragglerWaves]
    P[doneResult buildSearchResult]
  end
  setup --> B --> C --> D --> E --> F --> G --> H --> I --> J --> K --> L --> M --> N --> O --> P
```

**Detailed conditions and modules**

1. **`runBulkMandatoryBootstrapPass`** (`phases/bootstrap.js`)  
   - When: multi-archive and (`bulkRecallMode` **or** `sectionQuick` **or** `fewMultiWide`), not `stopEarly`.  
   - Builds tasks: **one query per archive index** (sparse when `N > 8`), systematic term, `skipRel` true, `noJitter` true.  
   - Purpose: seed the pool before giant P1 fan-out.

2. **`runLatticeWaves`** (`phases/lattice.js`)  
   - When: `LATTICE_WAVES > 0` (bulk multi-archive only in current config).  
   - Interleaved theme × source waves with `latticeSkipRel`.

3. **`runBulkVocabFileSweep(preP1)`** (`phases/vocab-sweep.js`)  
   - When: `bulkRecallMode && !singleArchive && N <= 14` (and not stopped / not already grid-full).  
   - Curated term-file stripes per (source × theme).

4. **`runBulkLabelCoverageSweep(preP1)`** (`phases/label-sweep.js`)  
   - When: bulk and **not** (`bulk && N > 14`) — i.e. skipped for large bulk sections.  
   - Label / anchor coverage tasks per (source × theme).

5. **`runPass1Rounds`** (`phases/pass1.js`)  
   - Core **P1**: `P1_ROUNDS` iterations. Each round builds tasks from **per-theme source lists** × **terms per round** (`P1_TERMS_PER_ROUND`), with `p1SkipRel` depending on profile (section-quick uses relaxed relevance in P1).  
   - Tasks chunked by `runTasksChunked` (respects `allowMoreApiWork` / `shouldAbortTasks`).  
   - May **return early** if `emitPartialMaybeShortcutSearch` (grid satisfied + short-circuit rules) or budget.

6. **`runBulkLabelCoverageSweep(postP1)`** — same gate as preP1 for large `N`.

7. **Post-P1 budget tweak** — Multi-archive: extends `hardUntil` by a tail (`sectionQuick` uses a shorter tail than default).

8. **`runPass2Section`** (`phases/pass2.js`)  
   - When: `P2_ENABLED` and thin themes / grid short / `maxTotal` gates (see file).  
   - Extra terms × sources for under-filled themes; `p2SkipRel` includes `sectionQuick`.

9. **Bulk post-P2 sweeps** — `runBulkVocabFileSweep(postP2)` and optionally `runBulkLabelCoverageSweep(postP2)` if `N <= 14`.

10. **Cat-merge gate reset** — If assembly is not `gridAssemblyFull()`, forces `skipP2AndLR` and `stopEarly` false so LR is not wrongly skipped.

11. **`runLastResortRounds`** (`phases/last-resort.js`)  
    - **`LR_ROUNDS_USE` rounds** while `totalBuckets() < maxTotal` (pool target, not display `count`).  
    - Clears source caps each round; escalates `lrN` (rows requested) and `skipRel` logic by round/theme counts.  
    - Can exit early when assembled grid is satisfied or partial shortcut fires.

12. **Bulk post-LR vocab** — `postLR`, optional `postLRdeep` if still short; label sweep postLR when `N <= 14`.

13. **`runSaturationPreCatPhases`** (`phases/saturation/pre-cat.js`)  
    - Single-archive: long **fill** loop with `relaxMultiFill`, optional desperate mode, `clearSourceCaps`, many `timedQueryInstrumented` tasks.  
    - Multi-archive: **multi saturation fill rounds**, **rescue**, **desperate** waves — round counts depend on `bulk` vs `sectionQuick` vs default (`MULTI_SAT_FILL_MAX_ROUNDS`, `MULTI_DESPERATE_MAX_WAVES`).  
    - Uses `assembledShortOfCount`, `bulkPastSaturationWall`, `ensureBulkSaturationClock`.

14. **`await catResultsPromise`** (`index.js`)  
    - Waits for initial **Wikimedia category** batch; merges rows into pool via `bucketAdd(..., skipRel true, ...)` for each category theme.

15. **`runSaturationPostCatPhases`** (`phases/saturation/post-cat.js`)  
    - **Final / hunt** loops after categories; max rounds from `POST_CAT_FINAL_MAX` / `POST_CAT_HUNT_MAX` (profile-dependent).

16. **`runMandatoryStragglerWaves`** (`phases/saturation/wave.js`)  
    - When: not `singleArchive`, assembled length `< count`, not past bulk saturation wall.  
    - Sets `lateSaturationPhase`, `relaxMultiFill(true)`.  
    - Loops up to **14** waves (or **16–24** for some bulk shapes), each wave prioritizing **never-attempted fetchers**, then random themes × sources.  
    - “Close enough” break: non-bulk, elapsed ≥ 60s, ≥ 92% of count assembled, diversity not catastrophic.

17. **Final stats log** and **`doneResult()`** → `buildSearchResult()`  
    - Chooses `frozenGrid` vs fresh `assembleResults(count)` depending on `singleArchive` / `bulkRecallMode`.  
    - Sets `complete` when `results.length >= count` **and** `resultsSatisfied` (includes **minimum distinct record sources** in the assembly for multi-archive).

---

## 6. Assembly and “done” criteria

- **`assembleResults(count)`** (`pool/assembler.js`): round-robin / bulk floor pass / relaxed fill — builds up to `count` items with per-source caps and URL dedup inside the slice.  
- **`resultsSatisfied(out)`**: `out.length >= count` and, for multi-archive with multiple selected sources, **`distinctRecordSourcesInAssembly(out) >= minDistinctSourcesForGrid()`**.  
- **`minDistinctSourcesForGrid`**: function of `sourcesToQuery.length`, `N`, elapsed time, and profile — **can relax** toward “only as many museums as actually have buckets” after waiting (section-quick has **faster** relax times than older defaults).

So a run can have **large `totalBuckets`** but **slow wall time** if `sat` stays false (diversity) or phases keep scheduling until `maxTotal` / straggler waves complete.

---

## 7. When scheduling stops (`SearchBudget`)

**`allowMoreApiWork`** / **`shouldAbortTasks`** (`orchestration/budget.js`) — consulted from `runTasksChunked`, `withConcurrency`, and phase loops. Stops include (non-exhaustive):

- Absolute **`allowWorkAbsoluteEnd`** (very large; fuse bumps can extend early/late ends).  
- **Completion fuse** — `earlyFuseMs` + `lateCompletionFuseMs` from `SearchBudget` construction. For **9–56 themes** × all archives, the early fuse is **capped** (~2–3 minutes from `count`), the late tail is **90s** (not 10 minutes), and when the fuse is hit **wide multi-archive** runs (`wideMultiTightOrchestration`, not bulk) **stop** instead of repeatedly **`_bumpCompletionFuse300k`**. **Bulk** (57+ themes) keeps the long fuse and per-theme extension.  
- **Bulk saturation wall** (`bulkPastSaturationWall`) after soft/absolute windows.  
- **Assembly plateau** (small-N multi-archive edge case).  
- **Satisfied + deep pool** early stop (multi-archive, non-bulk, many themes).  
- **`_sectionQuickPartialEnough`** — partial grid + deep pool + minimum elapsed.  
- **Diversity chase timeout** — assembled length ≥ `count`, pool ≥ `count`, but not `sat` for too long (`DIVERSITY_CHASE_MAX_MS`, **shorter for `sectionQuick`**).  
- **No potential new source** — every selected fetcher attempted and has a bucket; still diversity-short; after elapsed threshold (**shorter for `sectionQuick`**).  
- **Stagnation** — pool below target and no growth for tiered windows (`_stagnationThresholds`); **`_wideMultiTightDeferStagnation`** shields section-quick and few-multi-wide until assembly reaches ~45% of `count` or the UX wall nears.  
- **Fuse bump** — past fuse, some paths extend the window by **+120s** per bump (not +300s). **`stretchCompletionFuseFromNow`** clamps requested extensions: **≤75s / ≤90s** per call for 4–56 themes, **≤240s** for bulk catalog — post-cat no longer passes 7–20 minute stretches each wave.

---

## 8. Short-circuit and partial UI

- **`emitPartialIfBetter`**: if `assembleResults(count)` is **satisfied**, may set **`frozenGrid`**, call **`onGridReady`**, update **`onPartial`**.  
- **`emitPartialMaybeShortcutSearch`**: only returns true (stopping phases that check it) if partial is satisfied **and** **`multiArchiveOkToShortCircuit()`** — e.g. section-quick may exit when `gridAssemblyFull()`; smaller multi-archive runs may require **all fetchers attempted** first.

---

## 9. File map (quick reference)

| Concern | Primary files |
|--------|------------------|
| Orchestration root | `src/search/index.js` |
| Tuning table | `src/search/search-config.js` |
| Time / stop rules | `src/search/orchestration/budget.js` |
| One HTTP task | `src/search/orchestration/task-factory.js` |
| Concurrency | `src/search/orchestration/concurrency.js` |
| Source rotation | `src/search/orchestration/source-selector.js` |
| Term picking | `src/search/terms/sampler.js`, `fetcher-term-jitter.js` |
| Pool + dedup | `src/search/pool/bucket-pool.js` |
| Grid assembly | `src/search/pool/assembler.js` |
| Relevance | `src/search/relevance/index.js`, `noise-guards.js` |
| Phases | `src/search/phases/*.js`, `phases/saturation/*.js` |
| HTTP API | `server.js` (`/api/search`, `/api/search/stream`) |

---

## 10. Environment / debugging

- **`ICONOTHICA_API_TRACE=1`** — retain HTTP trace in `doSearch` result and verbose API sink behaviour.  
- Console: `[doSearch] mandatoryBootstrap …`, `[doSearch] lattice wave …`, `[doSearch] stats …`, and incomplete-search diagnostics from `buildSearchResult`.

---

*This file describes the pipeline as implemented in the repository; if you change `search-config.js`, `budget.js`, or phase modules, update this document to match.*
