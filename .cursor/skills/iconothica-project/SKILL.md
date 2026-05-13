---
name: iconothica-project
description: Guides work on the Iconothica (ICONOTHICA) Node discovery app—theme CSV, per-theme term modules, node build-themes.js, generated themes.js, multi-archive search, mosaic endpoints, public UI, and npm test. Use when editing themes or terms, search or relevance behavior, src/sources.js adapters, server.js routes, or docs under docs/.
---

# ICONOTHICA / The Iconotheca

## Product vs repo name

- **UI / docs title:** The Iconotheca  
- **Package / folder:** `iconothica` / `ICONOTHICA`  
- Do not rename one to match the other; both appear intentionally.

## Read first (orientation)

For architecture, API table, and env vars, load **[docs/ICONOTHECA.md](../../../docs/ICONOTHECA.md)** when the task spans more than a single file.

## Theme and term workflow (most common edits)

1. **Authoritative catalogue row** — `THE ICONOTHECA — Thematic Parameters & Search Terms.csv` (repo root; special filename with em dash).
2. **Large term lists** — `src/config/terms/per-theme/<themeKey>.js` exporting an array of strings. Optional overrides: `src/config/terms/per-theme-json/<themeKey>.json`.
3. **Build step (required after CSV or per-theme changes)** — from repo root:

   ```bash
   node build-themes.js
   ```

4. **Generated output (do not hand-edit for term content)** — `src/config/themes.js` (and related snippet outputs the build writes). The build **merges** per-theme modules, prior `themes.js`, CSV, anchors, and extended data; see **[docs/PER-THEME-TERMS.md](../../../docs/PER-THEME-TERMS.md)**.
5. **Overrides and policy** — `src/config/build-parts/` (`anchor-overrides.js`, `must-match-overrides.js`, `merge-into.js`, etc.). Changing relevance guards often touches **`must-match-overrides.js`** alongside new noisy terms.

Term-count goals and audit commands: **[docs/theme-term-standard.md](../../../docs/theme-term-standard.md)** and **[docs/TERM_OPTIMIZATION_PLAYBOOK.md](../../../docs/TERM_OPTIMIZATION_PLAYBOOK.md)** when bulk term work is in scope.

## Runtime and tests

```bash
npm install   # if needed
npm start     # node server.js — default http://localhost:8000 ; PORT from env
npm test      # node --test test/*.test.js
```

Secrets and optional integrations: **`.env`** (see **`.env.example`**). Server route overview lives in the header comment of **`server.js`**.

## Code map (where to look)

| Area | Location |
|------|-----------|
| Static UI | `public/` (e.g. `public/index.html`) |
| HTTP server, SSE, proxy | `server.js` |
| Search orchestration | `src/search/` (`index.js`, `search-config.js`, `phases/`, `pool/`) |
| Archive adapters | `src/sources.js` |
| Theme runtime config | `src/config/` (generated `themes.js` + loaders) |
| Split / export tools | `scripts/README-split-tools.md` |

Mosaic batch flow: **[docs/mosaic-pipeline.md](../../../docs/mosaic-pipeline.md)**.

## Editing discipline

- After **any** change to the CSV, `per-theme/*.js`, `per-theme-json/*.json`, or most `src/config/build-parts/*`, run **`node build-themes.js`** and ensure the app or tests still load.
- Prefer **small, focused diffs**; this repo has hundreds of theme files—avoid drive-by reformatting unrelated themes.
- For API traffic shaping (caching, batching, concurrency) in this codebase, the separate project skill **api-call-optimization** may apply; this skill does not duplicate that content.

## Optional npm scripts

- `npm run search:report` — `scripts/iconothica-search-report.js`
- `npm run search:api-probe` — `scripts/iconothica-api-probe.js`
- `npm run etsy:urls:json-to-xls` — Etsy listing helper (optional dependency path)

Use **`node scripts/<name>.js`** when a script is not wired in `package.json`.
