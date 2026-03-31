# Theme search terms — modular layout

Long-form overview: **`docs/PER-THEME-TERMS.md`**.

## Where everything lives

| Location | Role |
|----------|------|
| **`src/config/terms/per-theme/<themeKey>.js`** | **One file per UI theme button.** Export `module.exports = [ 'search phrase', … ];` |
| **`src/config/terms-extended.js`** | Stub only: `{ EXTENDED_TERMS: {} }`. Real lists are **not** here. |
| **`src/config/load-extended-terms.js`** | Loads stub → merges every `per-theme/*.js` → optional `per-theme-json/*.json` overrides |
| **`THE ICONOTHECA … .csv`** | Base labels + seed terms; merged in `build-themes.js` |
| **`src/config/themes.js`** | **Generated** — do not edit by hand. Run `node build-themes.js` |

After `build-themes.js`, each theme’s final term pool is a **deduped merge** of:  
`per-theme/<key>.js` + previous `themes.js` + CSV terms + anchor phrases.

---

## Day-to-day workflow

1. Edit **`src/config/terms/per-theme/<key>.js`** for the theme you care about.
2. Run **`node build-themes.js`**
3. Restart the app / reload if needed.

Optional JSON override for a single theme (wins over the `.js` file):  
`src/config/terms/per-theme-json/<key>.json` → array of strings → `node build-themes.js`

---

## Re-export full merged lists from `themes.js` into `per-theme/` (freeze snapshot)

Use when you want every file to match exactly what is currently in the built `themes.js` (hundreds of terms where the build already merged them):

```bash
node build-themes.js
node scripts/export-per-theme-from-themes.js
# preview only:
node scripts/export-per-theme-from-themes.js --dry-run
```

Writes **`src/config/terms/per-theme/<key>.js`** for **all** keys (including empty arrays).  
Prefer this over `export-all-per-theme-modules.js` (deprecated duplicate).

---

## Dump to JSON / alternate folder (inspection, diff, AI tools)

Same merged object the build uses (`per-theme/*.js` + stub + JSON overrides):

```bash
node scripts/split-extended-terms-per-theme.js
node scripts/split-extended-terms-per-theme.js --format=js --out=/tmp/theme-export
```

Default output: `src/config/terms/per-theme-json/*.json` (will **override** those keys on the next build if you keep the files there).

---

## Thin themes (~few terms)

If a theme still has a short list after build, expand **`per-theme/<key>.js`** directly.  
Rough stats after build: check with:

```bash
node -e "const{T}=require('./src/config/themes.js');const a=Object.values(T).map(x=>x.terms.length);console.log('avg',a.reduce((s,n)=>s+n)/a.length|0,'min',Math.min(...a),'max',Math.max(...a));"
```

---

## Legacy: line-based `part-NN-*.js` splitter

Splits an old monolithic `var EXTENDED_TERMS = { … }` into chunks (only if you still use that pattern):

```bash
node scripts/split-terms-extended.js
```

The live project uses **`per-theme/<key>.js`** instead.
