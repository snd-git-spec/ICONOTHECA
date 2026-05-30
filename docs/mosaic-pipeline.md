# Mosaic pipeline

Mosaic loads random artwork tiles through **`GET /api/mosaic/batch`** (JSON) and **`GET /api/mosaic/stream`** (SSE — primary UI path when `EventSource` is available). Core logic lives in **`src/slideshow-random.js`**; routes in **`server.js`**.

---

## End-to-end (browser → server)

```mermaid
flowchart LR
  subgraph client["Browser (public/index.html)"]
    MP[mosaicPump]
    ST["GET /api/mosaic/stream?n=…&slot=…&fresh=…&exclude=…"]
    MB["GET /api/mosaic/batch?…"]
    EX[exclude fingerprints]
    MP --> ST
    MP --> MB
    EX --> ST
    EX --> MB
  end
  subgraph server["server.js"]
    HS[handleMosaicStream / handleMosaicBatch]
    SR[slideshow-random.fetchRandomSlideshowWorksBatch]
    HS --> SR
  end
  ST --> HS
  MB --> HS
  SR --> OUT[work rows]
```

Each work row carries **`_theme`**, **`_themeLabel`**, **`_slideshowTerm`**, and **`_slideshowFetcher`** (which API produced the hit).

---

## Query parameters (batch + stream)

| Param | Meaning |
|--------|--------|
| **`n`** | Desired batch size (clamped server-side; client default **16**). |
| **`exclude`** | Comma-separated fingerprints (same scheme as Discover / `imageUrlFingerprint`) so the server can skip recently seen images. |
| **`slot`** | `0`, `1`, or `2`. Three parallel client connections use **disjoint** Commons `sroffset` bands and Europeana `start` bands so pumps do not all sample the same slice. |
| **`fresh`** | When `fresh=1`, the server **does not** merge the long rolling `MOSAIC_SERVER_RECENT_FP` buffer into the exclude set — only the client `exclude` list applies. Used after **Clear** and the first paint when entering Mosaic so re-roll is real. **`fresh` also skips `mosaicWarmDrain`** (no stale warm-pool tiles after Clear) and avoids pushing book-heavy / text-page surplus rows into the warm pool for that batch. |
| **`themeSession`** | Opaque id (uuid from `sessionStorage.iconothecaMosaicThemeSession`). Server keeps a **shuffled queue of all theme keys** per id; each wave **pops** keys without replacement (serialized across parallel streams). When empty, queue **reshuffles** and **`lap`** increments. Response/`done` includes **`themesRemaining`**, **`themesInLap`**, **`lap`**. |

**`build-themes.js`** regenerates **`public/index.html`**; keep mosaic client logic in sync there.

---

## SSE: `/api/mosaic/stream`

- **Method:** `GET` only. **CORS:** enabled like other JSON mosaic routes.
- **Transport:** `text/event-stream`, heartbeats `:ping` every 5s, `retry: 15000`.
- **Events:** each logical message is one **`data:`** line containing JSON.

Payload shapes:

1. **`{ "kind": "progress", "phase": "mosaic" }`** — stream started.
2. **`{ "kind": "work", "work": { … } }`** — one tile (JSON-safe subset: URLs, title, artist, date, description, `_theme`, `_themeLabel`, `_slideshowTerm`, `_slideshowFetcher`). Rows may arrive **as soon as each fetcher returns** (via `onStreamWork`), then any remaining rows from the final assembled batch.
3. **`{ "kind": "done", "count", "distinctSources", "sourceCounts", "themesRemaining", "themesInLap", "lap", "clientDisconnected" }`** — finished successfully.
4. **`{ "kind": "error", "message" }`** — fatal error.

The client (`mosaicPump`) opens **three** `EventSource` connections with **`slot=0..2`** (staggered **0 / 40 / 80ms**), **`n=14`** per stream, and shared `fresh` on the first wave. Incoming `work` events are queued per slot and **round-robin** painted. After **3** tiles (or **5** / **1.4s** when only one source has contributed), the next pump may start **without waiting** for the slowest stream’s `done` (streams still drain on completion). Pause / resume / tab switch closes streams via **`mosaicCloseAllStreams`**. Set **`window.__ICONOTHECA_MOSAIC_STREAM_OFF__`** to force the legacy JSON batch path (`mosaicPumpJsonBatch`).

Returned batches are **`mosaicInterleaveWorksByFetcher`** on the server so SSE/JSON order alternates archives, not one source in a block.

---

## Batch pipeline: variety + speed

### Warm pool

A background-friendly buffer (**`MOSAIC_WARM_POOL`**, ~140 rows) is filled using **`_warmRefill`** batch calls. Normal batch/stream requests **drain at most ~30% of `want`** from the warm pool first (fast first tiles), then live waves fill the rest. **`fresh=1`** may drain **~15%** from warm when rows pass **`!mosaicRowLikelyNonVisual`**. Rows older than **3 minutes** (`_warmAt`) are dropped on drain. Surplus wave rows are pushed back (deduped, no book-heavy / text-page rows), and async refill is scheduled.

### In-flight coalescing

Museum fetches (not Wikimedia/Europeana) go through **`getOrRunMosaicInflight`** keyed by `(fetcherName, term, clientSlot)` with a short TTL (~14s). Parallel streams (`slot=0..2`) do not share one HTTP chain for the same museum+term. **`fresh=1`** clears in-flight entries for that batch.

### Session theme marathon

- Client sets **`iconothecaMosaicThemeSession`** on Mosaic enter and **Clear**; sends **`themeSession`** on every batch/stream.
- **`mosaicThemeSessionTake`** pops distinct theme keys for all parallel slots (locked per session id).
- **`fillWorksFromPool`** caps **one tile per theme** per batch when `themeSession` is active.

### Per-fetcher search strings (`runWave`)

- **`mosaicPickBatchTerm`**: **All** fetchers use **`mosaicBatchRandomSearchString`** — dual-term draws from **`getAllExpandedSearchTermsDeduped`** with **`mosaicCatalogPickIndex`** jitter (sum of two random indices mod length, not uniform head sampling). Row metadata (`_theme`, `_themeLabel`) still comes from the wave’s theme key.
- **`mosaicPageBump`**: per-wave offset passed in **`runSourceWithTimeout`** for **Wellcome** (page from `totalResults`), **Art Institute of Chicago** (page up to 40), **Cleveland** (`skip` lanes).
- **`MOSAIC_GLOBAL_USED_TERMS`** (~90s TTL): terms used in recent mosaic batches are seeded into each request’s `batchUsedTerms` so the three parallel streams rarely repeat the same query in one pump. Cleared on **`fresh=1`**.
- **Without `themeSession`:** **`mosaicThemeDeckPop`** + recent-theme avoidance (~15% jitter to **`randomThemeKey`** excluding recent keys).

### Slot-banded offsets

For each request, **`opts.slot`** fixes bands aligned with the client:

- **Commons** `sr` bump: partition of **`0…8000`** into three bands (by slot), random offset inside the band, per-fetcher jitter still applied in-wave.
- **Europeana** `euStart` bump: partition of **`0…25000`** into three bands (same idea).

### Wave composition (two-phase wave 1)

**Wave 1 (parallel):** **Wikimedia** + **Europeana** (~1.8–2.0s) run **together with** **`pickMuseumRingSlice(4)`** museums (~2.2–2.4s) — wall-clock is the slower leg, not the sum. If **`pool.length >= 2`**, a partial **`fillWorksFromPool`** + **`mosaicStreamFilledWorks`** runs before assembly. Rescue **`fastRingFresh`** / twin **`MOSAIC_FAST_WAVE_MORE`** waves still exist when the pool is thin.

The global **`MOSAIC_WAVE_MUSEUMS`** ring advances **`_mosaicMuseumRingIdx`** so concurrent batch/stream calls see different slices.

**Early abort:** **`mosaicWaveShouldAbort`** — pool **`min(want, 8)`**, themes **`min(6, wave size)`**, **≥ 4** fetchers, **≥ 2** museums. **Wikimedia** concurrency **3** (600ms release cooldown); **150ms** retry when at cap.

**Source mix (anti–AIC spam):** SSE uses **`mosaicTryStreamWork`** caps (AIC/Met ≈ **`ceil(want/10)`**, min 2). Partial fills interleave before stream. Museum ring uses **`mosaicFetcherRingSortKey`** (+10 on Chicago/Met). Client early pump: **≥ 3** tiles, or **≥ 5** / **1.4s** if only one source so far.

**Early return:** if assembled **`works.length >= ceil(want × 0.75)`** after phase B + fill, skip twin 5.5s waves.

**Theme booster:** if distinct themes in the pool are still low after wave 1, a short Wiki/Europeana-only wave (~2.5s) runs before assembly — **skipped when `fresh=1`**. Wave 1 timeout is **3600ms** on fresh (4200ms otherwise).

### Pool → grid (`fillWorksFromPool`)

1. **Stratify-first:** after shuffling the pool, take **up to `min(8, ceil(want/2))`** rows from **distinct** `_slideshowFetcher` values (image + exclude checks).
2. **Tier caps** (`mosaicSrcTierCap`) — AIC/Met and book-heavy sources have tighter caps.
3. **Third pass** fills remaining slots; when the batch is already full, source caps still apply. Rows likely to be manuscript **pages** are deprioritized (~80% skip at pool ingest when the pool is healthy; same title heuristics as Wikimedia mosaic guards).

### `fresh` + exclude fingerprints

**Client:** **`mosaicRecordShownFingerprints`** runs from **`mosaicAppendWork`** and pushes all **`mosaicDedupKeysForWork`** keys (image fps, **`s:`** sourceUrl, **`series:`** title prefix) into **`mosaicHistoryFp`** for **`exclude=`** on later pumps and after **Clear**.

**Server:**

- **`MOSAIC_STICKY_RECENT`** (~100 entries): `sourceUrl`, image fingerprints, and **`mosaicTitleSeriesKey`** values from recently **returned** batches. Merged into the exclude set **even when `fresh=1`** so Clears do not immediately re-serve the same Wellcome work IDs.
- **`MOSAIC_SERVER_RECENT_FP`** (~220): merged only when **`fresh`** is false (normal pumps).

On **`fresh=1`**, the server also **`mosaicWarmPurgeForFresh()`** (drops warm-pool rows from book-heavy fetchers including **Wellcome**) and skips the theme booster wave.

### Wellcome mosaic entropy

**`fetchWellcome` / `fetchChicago` / `fetchCleveland`** (mosaic via **`runSourceWithTimeout`**): **`mosaicPageBump`** drives pagination — Wellcome uses **`totalResults`** when present (cap 40 pages), Chicago up to **`pagination.total_pages`**, Cleveland **`skip`** in 32 lanes. Wellcome broad query, shuffled candidates. **`fetchWellcome`** is in the book-heavy ring cap (~1–2 pool rows per batch).

### Title series dedup

**`mosaicTitleSeriesKey`** (e.g. same witness-seminar event with cover / programme / participant list) is applied in **`fillWorksFromPool`**, **`workMatchesExclude`**, client **`mosaicDedupKeysForWork`**, and the sticky window — at most one tile per series per batch/pump when titles match.

---

## Single-tile path (`/api/mosaic/next`)

**`fetchRandomSlideshowWork`** uses one random theme + **`randomTermForMosaic`** and a handful of parallel fetchers. Separate from the batch term strategy.

---

## File map

| Piece | Where |
|--------|--------|
| Batch + stream entry | `fetchRandomSlideshowWorksBatch`, `streamRandomSlideshowWorksBatch` |
| Museum ring + bias | `pickMuseumRingSlice`, `_mosaicMuseumRingIdx`, `MOSAIC_WAVE_MUSEUMS`, `_mosaicFetcherCounts` |
| Broad terms | `MOSAIC_BROAD_VISUAL_TERMS`, `mosaicBatchBroadArtTerm` |
| Theme marathon | `mosaicThemeSessionTake`, `MOSAIC_THEME_SESSIONS`, `mosaicBatchTermForSlot` |
| Aggregator terms | `mosaicBatchSingleRandomTerm` |
| Waves / pool / abort | `runWave`, `fastRingFresh`, `runSourceWithTimeout`, warm pool helpers |
| Assembly | `fillWorksFromPool`, `mosaicSrcTierCap` |
| Client | `public/index.html` (`mosaicPump`, `mosaicPumpJsonBatch`, `mosaicStreamUrlsToTry`, `mosaicAppendWork`) |
| Generated HTML | `build-themes.js` (`buildIndexHtml` — keep mosaic block aligned) |

---

## Static fallback (no Node server)

**`public/mosaic-client-fallback.js`** — when `/api/mosaic/batch` is unavailable:

- **`crypto.getRandomValues`** for shuffles and offsets when present (else `Math.random`).
- **Slot-banded** Commons `sroffset` and Europeana **`start`** (same three-band scheme as the server).
- **Met** (`collectionapi.metmuseum.org`) and **Art Institute of Chicago** (`api.artic.edu`) as extra direct APIs alongside Commons/Europeana for closer parity to the server mix.

For CORS, public APIs must allow the site origin; if blocked, Commons/Europeana may still succeed.
