# Mosaic pipeline

Mosaic loads random artwork tiles through **`GET /api/mosaic/batch`** (JSON) and **`GET /api/mosaic/stream`** (SSE — primary UI path when `EventSource` is available). Core logic lives in **`src/slideshow-random.js`**; routes in **`server.js`**.

---

## End-to-end (browser → server)

```mermaid
flowchart LR
  subgraph client["Browser (public/index.html)"]
    MP[mosaicPump]
    ST["GET /api/mosaic/stream?n=10&slot=0"]
    EX[exclude fingerprints]
    MP --> ST
    EX --> ST
  end
  subgraph server["server.js"]
    HS[handleMosaicStream]
    SR[fetchRandomSlideshowWorksBatch]
    HS --> SR
  end
  ST --> HS
  SR --> OUT[work rows]
```

Each work row carries **`_theme`**, **`_themeLabel`**, **`_slideshowTerm`**, and **`_slideshowFetcher`** (which API produced the hit).

---

## Query parameters (batch + stream)

| Param | Meaning |
|--------|--------|
| **`n`** | Desired batch size (clamped server-side; client default **10**). |
| **`exclude`** | Comma-separated fingerprints (same scheme as Discover / `imageUrlFingerprint`) so the server can skip recently seen images. |
| **`slot`** | `0`–`7`. Parallel streams (when enabled) use **disjoint** Commons `sroffset` bands and Europeana `start` bands. Current client uses **one** stream (`MOSAIC_PARALLEL_BATCHES=1`). |
| **`fresh`** | When `fresh=1`, the server **does not** merge the long rolling `MOSAIC_SERVER_RECENT_FP` buffer into the exclude set — only the client `exclude` list applies. Used after **Clear** and the first paint when entering Mosaic. **`fresh` also skips book-heavy warm surplus** and clears in-flight coalescing — unless **`clear=1`** (see below). |
| **`clear`** | With **`fresh=1` + `clear=1`** (Mosaic **Clear** button): keep **`themeSession`** queue position and **term memory** (30 min TTL); advance theme queue by **2** pops; still apply client `exclude` for cleared tiles. Does **not** reset the theme marathon lap. |
| **`themeSession`** | Opaque id (uuid from `sessionStorage.iconothecaMosaicThemeSession`). Server keeps a **shuffled queue of all theme keys** per id; each wave **pops** keys without replacement. Response/`done` includes **`themesRemaining`**, **`themesInLap`**, **`lap`**. |
| **`debug`** | When `debug=1`, server logs each tile's theme, term, source, and warm flag to the console (`[mosaic] tile …`). Client: set `localStorage.iconothecaMosaicDebug=1` to log painted tiles in the browser console. |

**`build-themes.js`** regenerates **`public/index.html`**; keep mosaic client logic in sync there.

---

## SSE: `/api/mosaic/stream`

- **Method:** `GET` only. **CORS:** enabled like other JSON mosaic routes.
- **Transport:** `text/event-stream`, heartbeats `:ping` every 5s, `retry: 15000`.
- **Events:** each logical message is one **`data:`** line containing JSON.

Payload shapes:

1. **`{ "kind": "progress", "phase": "mosaic" }`** — stream started.
2. **`{ "kind": "work", "work": { … } }`** — one tile as each fetcher returns (`onStreamWork`). **No re-emit of the full batch at `done`.**
3. **`{ "kind": "done", "count", "distinctSources", "sourceCounts", … }`** — finished.
4. **`{ "kind": "error", "message" }`** — fatal error.

The client (`mosaicPump`) opens **`MOSAIC_PARALLEL_BATCHES`** `EventSource` connections (currently **1**) with **`n=MOSAIC_BATCH_N`** (10), shared `fresh` on the first wave. Incoming `work` events are queued per slot and **round-robin** painted.

**Anti-monolith (client):** at most **1 tile per source per drain call**; max **2 per source per pump** until **2+ sources** on grid; **deep mix exception** — same source may show up to **`mosaicDeepMixCap(n)`** (typically 3) tiles when **≥ 3 distinct `_theme`** values exist for that source in queue + grid. **`mosaicDrainAllStreamQueues`** caps at **`MOSAIC_DRAIN_ROUND_MAX`** (6) rounds — never flushes an entire SSE queue in one frame.

**Early continue:** after **1** tile + **250ms**, or **2** tiles from **≥ 2** sources; capped drain (3 rounds) before closing streams.

---

## Micro batch pipeline (`want <= 12`)

Used by the Mosaic tab pump (`n=10`). Goals: **fast first paint**, **multi-archive spread**, **Chicago/Met rescue-only**.

### Parallel micro wave

| Phase | Fetchers | Timeout | Notes |
|-------|----------|---------|--------|
| **Warm drain** | `MOSAIC_WARM_POOL` | instant | Up to **5** tiles; **skips Chicago/Met**; **max 1 per source** |
| **1** | Wiki + EU + `pickMuseumRingSliceForSpread(4)` | **900ms** | Single **`Promise.allSettled`** wave; **`mosaicMicroSpreadReady`** aborts early |
| **2 rescue** | `pickShuffledBatchFetchers(5)` | **1100ms** | Only if assembled `works.length === 0` |

Wiki/EU `nAsk` capped at **10** for micro. Phase 1 replaces the old sequential 650ms + 950ms two-step wave.

**Stream caps (micro):** Wiki/Europeana max **3** SSE `work` events per batch; heavy museums **0–1**.

**`mosaicDiversityTrim`:** when `distinctSources < 3`, caps each fetcher to **1** tile unless that fetcher has **≥ 3 themes** (deep mix cap).

### Search terms (`mosaicPickBatchTerm`)

| Fetcher | Term |
|---------|------|
| **Europeana** | `mosaicBatchBroadArtTerm` (visual vocabulary); random **`sort`** on mosaic path |
| **Wikimedia + museums** | **`mosaic-term-sampler.js`** — Discover-style systematic walk + **stratified segment picks** per wave slot; 30 min term memory when `themeSession` is set |

Dual-term **`mosaicBatchRandomSearchString`** remains for large batches (`want > 12`) only where still referenced elsewhere; micro waves do **not** use it.

**Museum query boosters:** ~30% of museum queries get a suffix from **`mosaicQueryVariant`** (`painting`, `engraving`, `portrait`, etc.).

### Chicago / Met policy

- **Excluded** from `pickMuseumRingSliceForSpread` (spread phases).
- **Rescue wave** may include Chicago via `pickShuffledBatchFetchers`.
- **Stream cap:** 0 Chicago tiles until another fetcher has streamed; max 1 for `want <= 12`.
- **`mosaicDiversityTrim`** always runs before micro return (including warm-only early fill).

---

## Large batch pipeline (`want > 12`)

Unchanged broad strategy: parallel **aggregator + museum** waves (`MOSAIC_AGG_WAVE_MS` / `MOSAIC_MUSEUM_WAVE_MS`), warm pool up to ~30% of `want`, theme marathon caps, rescue waves when thin.

**Early abort** (large batches only): `mosaicWaveShouldAbort` may abort Wiki/Europeana in-flight when the pool is healthy — **not** used in micro staged waves.

---

## Warm pool

Background buffer (**`MOSAIC_WARM_POOL`**, ~140 rows) filled via **`_warmRefill`**. Map rows are never stored in warm. Drain limits per event:

| Event | Warm drain |
|-------|----------------|
| Enter Mosaic (`fresh=1`, not clear) | Max **1** tile (micro) |
| Clear (`fresh=1&clear=1`) | **Skip** warm drain; purge warm pool + map rows |
| Normal pump | Max **2** tiles (micro) |

**`fresh=1`** (non-clear) purges book-heavy warm rows. Inflight coalesce is **bypassed** on `fresh=1` and `clear=1` so pumps do not share identical API responses within 14s.

---

## Map / cartography filter

[`src/mosaic-content-filter.js`](src/mosaic-content-filter.js) centralises map detection:

- **`mosaicTermLooksMapHeavy`** — blocks cartographic template terms in term picker (unless theme is `maps` / `cosmological_diagrams`)
- **`mosaicRowLikelyMap`** — drops map-titled rows in pool, warm, stream, and fill paths
- Wikimedia mosaic queries add `-incategory:"Maps of the world"`; Wiki/EU post-filters reject map rows **100%** (not probabilistic)

Mosaic term picks always use **`visualOnly=true`** (independent of `fresh`). The `maps` and `cosmological_diagrams` themes are deferred to the tail of theme queues.

---

## Pool → grid (`fillWorksFromPool`)

1. **Stratify-first** by `_slideshowFetcher`.
2. **Tier caps** (`mosaicSrcTierCap`, `mosaicSrcShareCapForFetcher`) — AIC/Met tighter on small `want`.
3. **`mosaicDiversityTrim`** on micro batches before return.

---

## Randomisation policy

Eight editorial layers (aligned with Discover where possible):

| Layer | Mechanism |
|-------|-----------|
| **Themes** | `themeSession` shuffled queue; **35% cooldown** on deck/session refill; **LRFU** bias (`themeLastUsedAt`) on session lap rebuild |
| **Terms** | `src/mosaic-term-sampler.js` wraps Discover **`TermSampler`** — shuffled walk + stratified segment picks; session-scoped **30 min** dedup |
| **Sources** | Museum ring spread (`pickMuseumRingSliceForSpread`); fetcher zero-streak deprioritisation |
| **API params** | Commons/Europeana offset bands per `slot`; `mosaicPageBump` for paginated museums; Europeana **`sort`** rotation |
| **Parallel fetch** | Micro: one **allSettled** wave (6 fetchers, 900ms); large batches: parallel aggregator + museum waves |
| **Interleave + adjacency** | `mosaicInterleaveWorksByFetcher` then **`mosaicAvoidAdjacentDupes`**; client defers paint when new tile matches last cell source **and** theme |
| **Session memory** | Item fingerprints in `exclude` + sticky recent; **Clear** keeps `themeSession` + term cursor (`clear=1`) |
| **Query boosters** | **`mosaicQueryVariant`** suffixes on ~30% of museum queries |

**Clear behaviour:** client calls `fresh=1&clear=1` without resetting `sessionStorage.iconothecaMosaicThemeSession`; server advances theme queue by 2 and retains term memory.

---

## File map

| Piece | Where |
|--------|--------|
| Batch + stream entry | `fetchRandomSlideshowWorksBatch`, `streamRandomSlideshowWorksBatch` |
| Micro parallel wave | `MOSAIC_MICRO_PARALLEL_MS`, `pickMuseumRingSliceForSpread`, `mosaicMicroSpreadReady` |
| Terms | `mosaic-term-sampler.js`, `mosaicPickBatchTerm`, `mosaicQueryVariant` |
| Content filter | `mosaic-content-filter.js` — map term + row rejection |
| Order | `mosaicFinalizeWorksOrder`, `mosaicAvoidAdjacentDupes` |
| Museum ring | `pickMuseumRingSlice`, `pickMuseumForSlot`, `MOSAIC_WAVE_MUSEUMS` |
| Client | `build-themes.js` → `public/index.html` (`mosaicPump`, `MOSAIC_BATCH_N`, grid caps, adjacency defer) |

---

## Static fallback (no Node server)

**`public/mosaic-client-fallback.js`** — when `/api/mosaic/batch` is unavailable, uses slot-banded Commons/Europeana plus Met and AIC where CORS allows.
