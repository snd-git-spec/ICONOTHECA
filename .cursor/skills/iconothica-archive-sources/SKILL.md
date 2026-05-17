 installed ---
name: iconothica-archive-sources
description: Adds or fixes Iconothica museum and library archive adapters in src/sources.js—fetch functions, module exports, env vars from .env.example, Te Papa gating, Wikimedia and Smithsonian rate queues. Use when wiring a new source, broken archive, NYPL, Te Papa, Fitzwilliam tokens, rate limits, or empty results from one backend.
disable-model-invocation: true
---

# Iconothica archive sources (`src/sources.js`)

## Where adapters live

- **Implementations:** [`src/sources.js`](../../../src/sources.js) — each **`fetchSomething(term, n, …)`** returns normalized result objects consumed by search.
- **Exported API:** bottom of `sources.js` — **`module.exports`** lists every symbol the server and search layer may import.

## Wiring a new archive into search

1. Implement **`fetchYourArchive`** in `sources.js` (follow an existing simple JSON API pattern; respect timeouts and empty arrays on failure).
2. **Export** it from `module.exports`.
3. In [`src/search/index.js`](../../../src/search/index.js), add the function to **`ALL_SOURCES`** and to **`FAST_SOURCE_ORDER`** (position matters for early thumbnails—read existing comments).
4. In [`src/search/orchestration/source-selector.js`](../../../src/search/orchestration/source-selector.js), add **`SOURCE_LABELS`** (and **`RECORD_SOURCES_BY_FETCHER`** / backend family entries if progress or grouping needs it—mirror neighbouring fetchers).

Missing any of steps 2–4 causes “dead” code or invisible archives.

## Environment variables

See **[`.env.example`](../../../.env.example)** for documented keys (NYPL, Te Papa, Fitzwilliam, Etsy, proxy allowlist, logging).

- **NYPL:** `NYPL_REPO_API_TOKEN` — enables reliable `fetchNypl` use.
- **Te Papa:** `TEPAPA_API_KEY` — guest token fallback is weaker for bulk; theme entry helpers live under [`src/config/tepapa-theme-entry-points.js`](../../../src/config/tepapa-theme-entry-points.js).
- **Fitzwilliam:** `FITZWILLIAM_API_TOKEN` (or bearer name noted in `.env.example`).

## Shared HTTP behaviour (read before tuning)

`sources.js` contains **cross-cutting limiters**, for example:

- **Wikimedia** — parallel cap + stagger + cooldown after throttling (avoid raising parallelism blindly).
- **Smithsonian** — serialized queue with adaptive stagger after **429** responses.

Changes here affect **every** search that hits those backends.

## Debugging

- **`npm run search:api-probe`** — quick reachability to a small fixed probe set (edit script to add hosts).
- **`npm run search:report`** — full **`doSearch`** with `--source <slug>` to isolate one archive (slug must match UI / server mapping for single-source mode).

## Related skills

- **iconothica-search-pipeline** — how `doSearch` schedules work after sources return rows.
- **iconothica-project** — overall repo map and `npm start` / tests.
