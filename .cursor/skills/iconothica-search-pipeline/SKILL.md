---
name: iconothica-search-pipeline
description: Explains Iconothica doSearch orchestration—buildSearchConfig, phases (seed, pass1, pass2, saturation, last-resort), term sampling, relevance/pool assembly, and CLI diagnostics. Use when debugging passes, rounds, wide vs bulk mode, empty grids, relevance, timeouts, or why no results; when using search:report or search:api-probe.
disable-model-invocation: true
---

# Iconothica search pipeline (`doSearch`)

## Read first

- Narrative map: **[docs/HOW-SEARCH-WORKS.md](../../../docs/HOW-SEARCH-WORKS.md)** (kept in sync with this skill).
- API overview: **[docs/ICONOTHECA.md](../../../docs/ICONOTHECA.md)**.

## Code entry

- **`doSearch`:** [`src/search/index.js`](../../../src/search/index.js) (required via [`src/search.js`](../../../src/search.js)).
- **Tuning knobs:** [`src/search/search-config.js`](../../../src/search/search-config.js) — scales **concurrency**, **fetchN**, bucket sizes, and phase enablement from **theme count N**, **single-archive vs all**, and **bulk** (`N > 56`) vs **section-wide** regimes. Read inline comments before changing numbers.
- **Risk / phase policy:** [`src/search/orchestration/search-policy.js`](../../../src/search/orchestration/search-policy.js).

## Phase shape (simplified)

[`src/search/phases/search-phase-plan.js`](../../../src/search/phases/search-phase-plan.js) composes **seed → fill → top-up**:

| Phase | Role |
|--------|------|
| Seed | Bootstrap / lattice / vocab & label sweeps when enabled |
| Fill | **Pass 1** — main fan-out [`pass1.js`](../../../src/search/phases/pass1.js) |
| Top-up | **Pass 2** [`pass2.js`](../../../src/search/phases/pass2.js), optional post-P2 sweeps |

Saturation and straggler waves: [`src/search/phases/saturation/`](../../../src/search/phases/saturation/). Last-resort: [`last-resort.js`](../../../src/search/phases/last-resort.js).

## Terms and pools

- **Sampling:** [`src/search/terms/sampler.js`](../../../src/search/terms/sampler.js) (`TermSampler`).
- **Buckets / grid:** [`src/search/pool/`](../../../src/search/pool/) (`BucketPool`, `PoolAssembler`).
- **Relevance / noise:** [`src/search/relevance/`](../../../src/search/relevance/) — interacts with **`MUST_MATCH`** from built themes.

## Archives list inside `doSearch`

`ALL_SOURCES` and **fast-first** reorder live in **`index.js`**. Any new `fetch*` must be wired there (see **iconothica-archive-sources**).

## CLI diagnostics (no browser)

```bash
npm run search:report -- --themes alchemy --count 48 --source all
# Add --trace for HTTP-ish tracing when supported by the script
```

Quick upstream HTTP checks only (not full search):

```bash
npm run search:api-probe
```

## Related skills

- **iconothica-project** — theme build loop and repo map.
- **iconothica-theme-curation** — term lists and `MUST_MATCH` when results are irrelevant, not just empty.
- **api-call-optimization** — generic dedupe / batching patterns (this skill stays pipeline-specific).

## SSE / production

Streaming route behaviour and proxy timeouts are noted in **ICONOTHECA.md** — long `doSearch` runs need adequate reverse-proxy read timeouts.
