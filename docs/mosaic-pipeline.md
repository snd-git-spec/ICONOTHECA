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

The client (`mosaicPump`) opens **three** `EventSource` connections with **`slot=0..2`** (and shared `fresh` on the first wave). Pause / resume / tab switch closes streams via **`mosaicCloseAllStreams`**. Set **`window.__ICONOTHECA_MOSAIC_STREAM_OFF__`** to force the legacy JSON batch path (`mosaicPumpJsonBatch`).

---

## Batch pipeline: variety + speed

### Warm pool

A background-friendly buffer (**`MOSAIC_WARM_POOL`**, ~140 rows) is filled using **`_warmRefill`** batch calls. Normal batch/stream requests **drain** the warm pool first (fast first tiles), push **surplus** wave rows back (deduped), and **schedule** async refill. This mixes content produced across several server-side waves. Requests with **`fresh=1`** skip the warm drain so the first tiles after **Clear** always come from a new wave.

### In-flight coalescing

Museum fetches (not Wikimedia/Europeana) go through **`getOrRunMosaicInflight`** keyed by `(fetcherName, term)` with a short TTL (~14s) so duplicate parallel work shares one HTTP chain.

### Session theme marathon

- Client sets **`iconothecaMosaicThemeSession`** on Mosaic enter and **Clear**; sends **`themeSession`** on every batch/stream.
- **`mosaicThemeSessionTake`** pops distinct theme keys for all parallel slots (locked per session id).
- **`fillWorksFromPool`** caps **one tile per theme** per batch when `themeSession` is active.
- Footer: **“Themes remaining this session: X / 497”** from the last `done` event.

### Per-fetcher search strings (`runWave`)

- **All slots** use **`mosaicBatchTermForSlot`**: theme pool term via **`mosaicBatchTermForTheme`** (visual-biased on `fresh`); manuscript-heavy theme keys fall back to **`mosaicBatchBroadArtTerm(..., true)`**.
- **Without `themeSession`:** **`mosaicThemeDeckPop`** + recent-theme avoidance (~15% jitter to **`randomThemeKey`** excluding recent keys).

### Slot-banded offsets

For each request, **`opts.slot`** fixes bands aligned with the client:

- **Commons** `sr` bump: partition of **`0…8000`** into three bands (by slot), random offset inside the band, per-fetcher jitter still applied in-wave.
- **Europeana** `euStart` bump: partition of **`0…25000`** into three bands (same idea).

### Wave composition (`fastRingFresh`)

Eight parallel backends: **Wikimedia**, **Europeana**, and **six** museums from **`pickMuseumRingSlice(6)`**. The global **`MOSAIC_WAVE_MUSEUMS`** ring advances **`_mosaicMuseumRingIdx`** so concurrent batch/stream calls see different slices. **`pickMuseumRingSlice`** sorts museums by ascending **`_mosaicFetcherCounts`** (rolling hits from returned rows) so underrepresented sources float to the front, then rotates by the shared index.

**Themes per wave:** **`themePick`** = **`THEME_KEYS`** shuffled, then **first N keys** — **without replacement** up to the wave size so eight slots get eight distinct themes when enough keys exist.

**Early abort:** each wave uses an **`AbortController`**. When the pool has at least **`min(want, 12)`** rows, **≥ 8** distinct themes (or wave size), and **≥ 4** distinct **`_slideshowFetcher`** values, remaining fetchers abort.

**Theme booster:** if distinct themes in the pool are still low after wave 1, a short Wiki/Europeana-only wave (~2.5s) runs before assembly.

### Pool → grid (`fillWorksFromPool`)

1. **Stratify-first:** after shuffling the pool, take **up to `ceil(want/3)`** rows from **distinct** `_slideshowFetcher` values (image + exclude checks).
2. **Tier caps** (`mosaicSrcTierCap`) — AIC/Met and book-heavy sources have tighter caps.
3. **Third pass** fills remaining slots; when the batch is already full, source caps still apply. Rows likely to be manuscript **pages** are deprioritized (~80% skip at pool ingest when the pool is healthy; same title heuristics as Wikimedia mosaic guards).

### `fresh` + server recent fingerprints

When **`fresh`** is false, **`mergeBatchExcludeWithServerRecent`** merges the client exclude set with **`MOSAIC_SERVER_RECENT_FP`** (last ~220 returned fingerprints process-wide). When **`fresh`** is true, only the client set is used — **Clear** and first-entry paths send **`fresh=1`**.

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
