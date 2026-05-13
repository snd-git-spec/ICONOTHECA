# Mosaic pipeline

Mosaic loads random artwork tiles through **`GET /api/mosaic/batch`** (primary path in the UI) and related routes. The implementation lives in **`src/slideshow-random.js`**.

---

## End-to-end (browser → server)

```mermaid
flowchart LR
  subgraph client["Browser (public/index.html)"]
    MP[mosaicPump]
    MB["GET /api/mosaic/batch?n=…&exclude=…"]
    EX[exclude fingerprints]
    MP --> MB
    EX --> MB
  end
  subgraph server["server.js"]
    HB[handleMosaicBatch]
    SR[slideshow-random.fetchRandomSlideshowWorksBatch]
    HB --> SR
  end
  MB --> HB
  SR --> JSON["JSON { ok, works[] }"]
  JSON --> MP
```

Each work row carries **`_theme`**, **`_themeLabel`**, **`_slideshowTerm`**, and **`_slideshowFetcher`** (which API produced the hit).

---

## Batch pipeline: why sources stay mixed

### Per-fetcher search strings (`runWave`)

The important behaviour (matches **`origin/main`**): **not every archive gets the same query.**

- **Wikimedia** and **Europeana** use **`mosaicBatchSingleRandomTerm`**: one random term from the merged catalog (good hit rate on aggregators).
- **Every museum / library fetcher** (including **Art Institute** and **Met**) uses **`mosaicBatchBroadArtTerm`**: short tokens from **`MOSAIC_BROAD_ART_TERMS`** (`painting`, `medieval`, `illuminated`, …). Long compound “esoteric” strings often return **no rows** on many APIs, while **AIC’s full-text search still scored well on those compounds** — that imbalance read as “all Chicago.” Broad terms give **all** museums a fair chance on the same wave.

Theme metadata (`randomThemeKey` + `themeLabel`) is still attached per slot for the lightbox; it is independent of the search string strategy above.

### Wave 1 composition (`fastRingFresh`)

Exactly **eight** parallel backends: **Wikimedia**, **Europeana**, and **six** museums from **`pickMuseumRingSlice(6)`**.

A **global** index **`_mosaicMuseumRingIdx`** walks **`MOSAIC_WAVE_MUSEUMS`** in order (the array is reshuffled each full revolution). **Concurrent** Mosaic batch requests share this index so **three parallel client pumps** do not all sample the **same** six museums and land on the same fast APIs every time.

### Pool → grid (`fillWorksFromPool`)

The pool is **shuffled**, then rows are taken with **per-fetcher tier caps** (`mosaicSrcTierCap`). Chicago/Met share a tighter cap than generic museums; book-heavy sources have their own ceiling. A second pass fills remaining slots without the cap.

### Follow-on waves

If the first wave returns nothing usable, two more **`fastRingFresh()`** waves run in parallel, then rescue **`pickShuffledBatchFetchers`** waves if still empty.

---

## Single-tile path (`/api/mosaic/next`)

**`fetchRandomSlideshowWork`** uses one random theme + **`randomTermForMosaic`** and a handful of parallel fetchers (`fetchWikimedia` + **`pickMosaicFetcher`** slots). This path is separate from the batch term strategy.

---

## File map

| Piece | Where |
|--------|--------|
| Batch entry | `fetchRandomSlideshowWorksBatch` |
| Museum ring | `pickMuseumRingSlice`, `_mosaicMuseumRingIdx`, `MOSAIC_WAVE_MUSEUMS` |
| Broad terms | `MOSAIC_BROAD_ART_TERMS`, `mosaicBatchBroadArtTerm` |
| Aggregator terms | `mosaicBatchSingleRandomTerm` |
| Waves / pool | `runWave`, `fastRingFresh`, rescue `pickShuffledBatchFetchers` |
| Assembly | `fillWorksFromPool`, `mosaicSrcTierCap` |
| Client | `public/index.html` (`mosaicPump`, exclude, `mosaicAppendWork`) |

For CORS / static fallback when the Node server is down, see **`public/mosaic-client-fallback.js`** (Wikimedia + Europeana only — different mix profile).
