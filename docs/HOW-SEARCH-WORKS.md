# How search works (Iconothica)

High-level map of the **Discover** pipeline. For routes and env vars see **[ICONOTHECA.md](ICONOTHECA.md)**.

## Entry point

- **`doSearch`** lives in [`src/search/index.js`](../src/search/index.js) (re-exported as [`src/search.js`](../src/search.js)).
- HTTP handlers call into this module; **`scripts/iconothica-search-report.js`** runs the same pipeline from the CLI for diagnostics.

## Inputs

- **Themes:** one or more keys from `THEMES` (merged terms, anchors, optional Wikimedia categories).
- **`count`:** grid target (clamped inside `doSearch`).
- **`source`:** single archive slug or `all` — selects which **`fetch*`** functions from [`src/sources.js`](../src/sources.js) participate.
- Optional **abort `signal`**, **progress / partial callbacks** (SSE path uses these).

## Configuration (`buildSearchConfig`)

[`src/search/search-config.js`](../src/search/search-config.js) derives concurrency, fetch page sizes, bucket caps, and phase flags from:

- Number of selected themes **N**
- Single-archive vs **all** archives
- “Wide” regimes (e.g. section-scale many themes vs **bulk** catalog-scale **N > 56**)

Tuning comments in that file explain why certain combinations need higher `fetchN` or concurrency so slow APIs do not serialize the run.

## Archive set

[`src/search/index.js`](../src/search/index.js) builds **`ALL_SOURCES`** (shuffled `fetch*` references) and reorders a **fast-first** subset for early thumbnails. Labels and backend grouping for progress UI live in [`src/search/orchestration/source-selector.js`](../src/search/orchestration/source-selector.js).

Adding a new archive requires a new **`fetch*`** in `sources.js`, **exports**, inclusion in **`ALL_SOURCES` / `FAST_SOURCE_ORDER`**, and usually **source-selector** labels (see project skill **iconothica-archive-sources**).

## Phases (orchestration)

Phase wiring is driven by `buildSearchConfig` + [`src/search/orchestration/search-policy.js`](../src/search/orchestration/search-policy.js).

Rough order (simplified; flags may skip blocks):

1. **Seed** — [`src/search/phases/search-phase-plan.js`](../src/search/phases/search-phase-plan.js): optional bulk bootstrap, lattice waves, vocab/label sweeps **before** heavy pass-1 fan-out.
2. **Fill** — **Pass 1** rounds ([`phases/pass1.js`](../src/search/phases/pass1.js)): main **theme × archive × term** work under a global concurrency pool.
3. **Top-up** — **Pass 2** ([`phases/pass2.js`](../src/search/phases/pass2.js)), optional post-P2 bulk sweeps.
4. **Saturation / last resort** — [`phases/saturation/`](../src/search/phases/saturation/) and [`phases/last-resort.js`](../src/search/phases/last-resort.js) to fill the grid when early passes underfill.

## Terms

[`src/search/terms/sampler.js`](../src/search/terms/sampler.js) (**`TermSampler`**) draws terms (and anchors) per theme; behaviour interacts with merged term lists from **`node build-themes.js`**.

## Relevance and assembly

- **Noise / MUST_MATCH** and related stats live under [`src/search/relevance/`](../src/search/relevance/).
- Per-source buckets and final grid assembly: [`src/search/pool/`](../src/search/pool/) (**`BucketPool`**, **`PoolAssembler`**).

## Diagnostics

- **`npm run search:report`** — full run summary (`--themes`, `--count`, `--source`, `--trace`).
- **`npm run search:api-probe`** — lightweight HTTP probes only (does **not** run `doSearch`).

## Timeouts

Per-query work is wrapped with **hard time caps** (`timedQuery` in `index.js`) so stuck upstream calls return empty and the run can continue.
