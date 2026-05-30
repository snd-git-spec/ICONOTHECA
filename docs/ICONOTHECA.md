# The Iconotheca (Iconothica)

**Iconothica** is a small Node.js application that powers **The Iconotheca**: a discovery surface for **art and cultural heritage images** drawn from many open collections and APIs at once. You pick one or more **themes** (curated art-historical and cultural topics), optionally narrow **which archives** to query, and the server fans out parallel searches, scores results for relevance, and assembles a **mosaic grid** of images—optionally streamed to the browser as work completes.

---

## What it does

- **Themed discovery** — Hundreds of themes (grouped into sections such as ancient worlds, Pacific cultures, modern movements, etc.) each carry **search terms**, **anchor terms** for cold starts, **must-match** phrases to reduce noise, and in some cases **Wikimedia Commons** category hints. Theme data is generated from the project’s thematic CSV and build scripts (`build-themes.js`, `src/config/themes.js`).
- **Multi-archive search** — One request can query many backends (museums, aggregators, libraries, Commons, etc.) defined in `src/sources.js`. The orchestration layer (`src/search/`) schedules work with concurrency limits, budgets, and several **passes** (bootstrap, primary passes, saturation, last-resort) so slow or rate-limited APIs do not block the whole run.
- **Streaming results** — `GET /api/search/stream` uses **Server-Sent Events (SSE)** so the UI can show partial grids while the search continues. JSON search is available at `GET /api/search`.
- **Discover orchestration bands** — Search tuning uses theme-count bands **A** (1 theme) through **E** (57+), grid bands **G1** (≤24 cells) / **G2** (25–47) / **G3** (≥48), and `continuation=1` on load-more. Profile resolver: [`src/search/orchestration/discover-profile.js`](src/search/orchestration/discover-profile.js). **A × G1**: fast wave only (no full bootstrap), ~56s wall, relaxed fast-wave ingest with occult MUST_MATCH. **C–D × G1**: fast wave then bootstrap only if pool &lt; liftoff. **Continuation**: no seed; strict P1. Client: 24 → 48 → 96 batches. After **3** streamed cards, the next load-more is scheduled for **immediately after** the current stream ends (not as a overlapping `continuation=1` mid-flight). Server **discover fast wave** is one wide parallel wave (Wiki, Europeana, Flickr on 1-theme, 5–6 museums). Band **A** always runs anchor bootstrap unless the pool already **assembles** ≥4 rows. Occult noise guards apply on all bands.
- **Mosaic / random browsing** — Endpoints such as `/api/mosaic/next`, `/api/mosaic/batch`, and `/api/mosaic/random-term` support random picks and batched loads for slideshow-style experiences, with optional **exclude** fingerprints to avoid repeats. Pipeline diagrams: **`docs/mosaic-pipeline.md`**.
- **Shop** — Optional **Etsy** integration (`GET /api/shop`) when Etsy API credentials are configured (see `.env.example` and `docs/etsy-shop.md`).
- **Static site** — The main UI lives under `public/` (e.g. `public/index.html`). The server also serves static assets and a **CORS image proxy** (`GET /proxy?url=…`) for thumbnails where browsers would otherwise be blocked.

---

## How to run it

```bash
npm install   # if needed
npm start     # runs node server.js
```

Default URL: **http://localhost:8000** (override with `PORT`). Load repo-root **`.env`** for API keys and shop settings (see `.env.example`).

---

## HTTP API (overview)

| Area | Route | Role |
|------|--------|------|
| UI | `GET /` | Main app (`public/index.html`) |
| Ops | `GET /health` | Liveness: `{ status, uptimeSec }` |
| Ops | `GET /health/ready` | Readiness stub: `{ status, ready, uptimeSec }` (extend with dependency checks if needed) |
| Search | `GET /api/search` | Full search, JSON response |
| Search | `GET /api/search/stream` | SSE stream; long searches need adequate proxy timeouts in production |
| Mosaic | `GET /api/mosaic/next` | Random image; `exclude=` fingerprints optional |
| Mosaic | `GET /api/mosaic/batch` | Batch random images (`n`, `exclude`) |
| Mosaic | `GET /api/mosaic/random-term` | Random `{ themeKey, term, label }` from merged theme pools |
| Themes | `GET /api/themes` | Theme catalogue for dropdowns |
| Images | `GET /proxy?url=…` | CORS proxy for image URLs |
| Shop | `GET /api/shop` | Cached Etsy listings JSON (if configured) |

Details and headers are documented in the comment block at the top of `server.js`.

---

## Architecture (high level)

```
public/          Static HTML/CSS/JS for The Iconotheca UI
server.js        HTTP server, routes, SSE, static files, proxy
src/config/      Themes (generated + helpers), Te Papa gating, etc.
src/search/      doSearch pipeline: config, phases, pool, relevance, assembler
src/sources.js   Per-archive fetchers, rate limits, API adapters
test/            Node test suite (npm test)
```

- **`doSearch`** (`src/search/index.js`) coordinates **term sampling**, **per-source buckets**, **relevance / noise guards**, and **pool assembly** into the final grid (`src/search/pool/assembler.js`).
- **Phase 1 (pass one)** — `src/search/phases/pass1.js` fans out **theme × archive × term** tasks under a global concurrency pool for multi-archive runs (no chunk barriers that serialized slow APIs). Task order is **shuffled**, then **round-robin by source** so many archives get an early slot. Depth (**rounds**, **terms per round**, **fetch page size**) comes from **`buildSearchConfig`** in `src/search/search-config.js` (section-wide, few-theme wide, single-theme ultra, bulk, etc.).
- **Search behaviour** scales with **how many themes** are selected, **grid size**, and **single vs all archives**—see `src/search/search-config.js` and `src/search/orchestration/search-policy.js` for the tuning knobs (concurrency, rounds, caps, “wide” vs “bulk” modes).

For deeper technical notes on terms and UI merges, see also:

- `docs/theme-term-standard.md`
- `docs/PER-THEME-TERMS.md`
- `docs/TERM_OPTIMIZATION_PLAYBOOK.md`
- `docs/mosaic-pipeline.md` (Mosaic batch flow, themes/terms/sources mix)

---

## Configuration

- **`.env`** (optional): API keys and secrets referenced in `server.js` and `src/sources.js`. `.env.example` lists common variables (Etsy, NYPL, Te Papa, Fitzwilliam, etc.). Many sources work in part without keys; others need tokens for reliable or full access.
- **Proxy / ops** (optional): `ICONOTHECA_PROXY_ALLOWLIST` restricts which hostnames `/proxy` may fetch (leave unset for local development). `ICONOTHECA_PROXY_MAX_BYTES` caps proxied response size. `ICONOTHECA_LOG_PLAIN=1` switches structured JSON logs to short plain lines. These are **server-side** only; they do not add debug UI to the public site.
- **Themes**: Authoritative thematic input is maintained in **`THE ICONOTHECA — Thematic Parameters & Search Terms.csv`**; `build-themes.js` regenerates `src/config/themes.js` and related artefacts.

---

## Tests

```bash
npm test
```

Runs the Node test suite under `test/`.

---

## Name

The product title in the UI is **The Iconotheca**; the repository/package name is **iconothica**. This document uses both forms as they appear in the codebase and interface.
