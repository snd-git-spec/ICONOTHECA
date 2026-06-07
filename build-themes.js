#!/usr/bin/env node
'use strict';
/**
 * build-themes.js
 * Reads the CSV and generates src/config/themes.js + a snippet for index.html
 * Run: node build-themes.js
 */

const fs   = require('fs');
const path = require('path');

// ── Read CSV ──────────────────────────────────────────────────────────────────
const csvPath = path.join(__dirname, 'THE ICONOTHECA — Thematic Parameters & Search Terms.csv');
const allLines = fs.readFileSync(csvPath, 'utf8').split('\n').filter(Boolean);
const { parseIconothecaThemeCsvLines } = require('./src/config/parse-iconotheca-theme-csv.js');
const rows = parseIconothecaThemeCsvLines(allLines.slice(1));

console.log(`Parsed ${rows.length} theme rows`);

// ── Load existing themes.js to preserve full term lists ──────────────────────
const existingPath = path.join(__dirname, 'src', 'config', 'themes.js');
let EXISTING_THEMES = {};
let EXISTING_MUST_MATCH = {};
let EXISTING_WIKIMEDIA_CATEGORIES = {};
try {
  const m = require('./src/config/themes.js');
  EXISTING_THEMES              = m.THEMES              || {};
  EXISTING_MUST_MATCH          = m.MUST_MATCH          || {};
  EXISTING_WIKIMEDIA_CATEGORIES = m.WIKIMEDIA_CATEGORIES || {};
  console.log(`Loaded ${Object.keys(EXISTING_THEMES).length} existing themes`);
} catch(e) {
  console.warn('Could not load existing themes:', e.message);
}

// ── Load extended terms ───────────────────────────────────────────────────────
let EXTENDED_TERMS = {};
try {
  const { loadExtendedTerms } = require('./src/config/load-extended-terms.js');
  const _loaded = loadExtendedTerms(__dirname);
  EXTENDED_TERMS = _loaded.EXTENDED_TERMS;
  _loaded.warnings.forEach((w) => console.warn(w));
  if (_loaded.perThemeModules) {
    console.log(`Loaded ${_loaded.perThemeModules} per-theme JS modules from terms/per-theme/`);
  }
  if (_loaded.jsonOverrides) {
    console.log(`Applied ${_loaded.jsonOverrides} theme overrides from per-theme-json/`);
  }
  console.log(`Loaded extended terms for ${Object.keys(EXTENDED_TERMS).length} themes`);
} catch (e) {
  console.warn('Could not load extended terms:', e.message);
}

// Helper: merge and deduplicate term arrays
function mergeTerms(...arrays) {
  const seen = new Set();
  const out  = [];
  for (const arr of arrays) {
    if (!arr) continue;
    for (const t of arr) {
      const key = t.trim().toLowerCase();
      if (key && !seen.has(key)) { seen.add(key); out.push(t.trim()); }
    }
  }
  return out;
}

const { ANCHOR_OVERRIDES } = require('./src/config/build-parts/anchor-overrides.js');
const { AUTHORITATIVE_EXTENDED_KEYS } = require('./src/config/build-parts/authoritative-extended-keys.js');
const { MUST_MATCH_OVERRIDES } = require('./src/config/build-parts/must-match-overrides.js');
const { MERGE_INTO } = require('./src/config/build-parts/merge-into.js');
const { NEW_ROWS } = require('./src/config/build-parts/new-rows.js');

for (const r of NEW_ROWS) rows.push(r);

// ── Build new THEMES, THEME_ANCHORS, MUST_MATCH ───────────────────────────────
const THEME_ANCHORS = {};
const THEMES        = {};
const MUST_MATCH    = {};

// Group by section for UI snippet
const SECTIONS = {}; // section -> [{key,label}]

for (const { section, key, label, terms } of rows) {
  // Anchors: use override if defined, else build smart defaults from key/label + shortest terms.
  // We avoid using terms.slice(0,5) because those are the most specific multi-word phrases
  // from the CSV (e.g. "tarot de marseille card") which return 0 hits from most museum APIs.
  if (ANCHOR_OVERRIDES[key]) {
    THEME_ANCHORS[key] = ANCHOR_OVERRIDES[key];
  } else {
    const seen = new Set();
    const anchors = [];
    // 1. Theme key as a plain readable phrase (most reliable single search term)
    const keyPhrase = key.replace(/_expanded$/, '').replace(/_/g, ' ');
    if (!seen.has(keyPhrase)) { seen.add(keyPhrase); anchors.push(keyPhrase); }
    // 2. Label words stripped of punctuation (catches "Divination & Tarot" → "divination tarot")
    const labelPhrase = label.replace(/[&,\/\-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!seen.has(labelPhrase)) { seen.add(labelPhrase); anchors.push(labelPhrase); }
    // 3. Shortest CSV terms first (shortest = most likely single-word or simple phrases)
    const sortedByLen = [...terms].sort((a, b) => a.length - b.length);
    for (const t of sortedByLen) {
      if (anchors.length >= 8) break;
      if (!seen.has(t)) { seen.add(t); anchors.push(t); }
    }
    THEME_ANCHORS[key] = anchors;
  }

  // THEMES.terms: per-theme module + previous build + CSV + anchor phrases
  // (Anchors were only in THEME_ANCHORS before, so sparse CSV + tiny per-theme/*.js
  //  starved later search rounds — union anchors into the term pool, deduped.)
  const csvTerms      = terms;
  const existingTerms = AUTHORITATIVE_EXTENDED_KEYS.has(key)
    ? []
    : ((EXISTING_THEMES[key] && EXISTING_THEMES[key].terms) || []);
  const extTerms      = EXTENDED_TERMS[key] || [];
  const anchorTerms   = THEME_ANCHORS[key] || [];
  const mergedTerms   = mergeTerms(extTerms, existingTerms, csvTerms, anchorTerms);

  THEMES[key] = {
    label,
    group: section,
    terms: mergedTerms,
  };

  // MUST_MATCH priority: explicit override > existing themes.js > derived from CSV
  if (MUST_MATCH_OVERRIDES[key]) {
    MUST_MATCH[key] = MUST_MATCH_OVERRIDES[key];
  } else if (EXISTING_MUST_MATCH[key] && EXISTING_MUST_MATCH[key].length) {
    MUST_MATCH[key] = EXISTING_MUST_MATCH[key];
  } else {
    // Derive must-match from the first few terms: take the most specific words
    const mm = new Set();
    for (const t of terms.slice(0, 3)) {
      const words = t.split(/\s+/);
      if (words.length >= 2) {
        mm.add(words.slice(0, 2).join(' '));
      } else {
        mm.add(t);
      }
    }
    const keyWords = key.replace(/_/g, ' ').split(' ');
    mm.add(keyWords[0]);
    MUST_MATCH[key] = [...mm].slice(0, 5);
  }

  // Section grouping for UI — skip themes that are merged into a parent
  if (!MERGE_INTO[key]) {
    if (!SECTIONS[section]) SECTIONS[section] = [];
    SECTIONS[section].push({ key, label });
  }
}

// UI: drop section headers with zero visible themes (all rows merged into parents)
const SECTIONS_UI = Object.fromEntries(
  Object.entries(SECTIONS).filter(([, list]) => list && list.length > 0)
);

// ── Preserve any existing WIKIMEDIA_CATEGORIES ────────────────────────────────
// (they are manually curated and not in the CSV)

// ── Write src/config/themes.js ───────────────────────────────────────────────
function jsVal(v) {
  return JSON.stringify(v, null, 0);
}

let out = `'use strict';
/**
 * AUTO-GENERATED by build-themes.js from:
 *   THE ICONOTHECA — Thematic Parameters & Search Terms.csv
 * ${rows.length} themes across ${Object.keys(SECTIONS).length} sections.
 *
 * THEME_ANCHORS  — short, precise terms used on the FIRST fetch per search
 *                  (pulled from curated CSV sample terms)
 * THEMES         — full term lists for subsequent fetches
 * MUST_MATCH     — at least one of these must appear in result text
 * WIKIMEDIA_CATEGORIES — manually curated Commons category lists
 */

var THEME_ANCHORS = {\n`;

for (const key of Object.keys(THEME_ANCHORS)) {
  out += `  ${JSON.stringify(key)}: ${jsVal(THEME_ANCHORS[key])},\n`;
}
out += `};\n\n`;

out += `var THEMES = {\n`;
for (const key of Object.keys(THEMES)) {
  const t = THEMES[key];
  out += `  ${JSON.stringify(key)}: { label: ${JSON.stringify(t.label)}, group: ${JSON.stringify(t.group)}, terms: ${jsVal(t.terms)} },\n`;
}
out += `};\n\n`;

out += `var MUST_MATCH = {\n`;
for (const key of Object.keys(MUST_MATCH)) {
  out += `  ${JSON.stringify(key)}: ${jsVal(MUST_MATCH[key])},\n`;
}
out += `};\n\n`;

out += `var WIKIMEDIA_CATEGORIES = `;
out += JSON.stringify(EXISTING_WIKIMEDIA_CATEGORIES, null, 2);
out += `;\n\nmodule.exports = { THEME_ANCHORS, THEMES, MUST_MATCH, WIKIMEDIA_CATEGORIES };\n`;

fs.writeFileSync(existingPath, out, 'utf8');
console.log(`✓ Wrote ${existingPath} (${rows.length} themes)`);

// ── Generate themes-snippet.html ──────────────────────────────────────────────
const DEFAULT_CHECKED = new Set([]);

let uiOut = '';
for (const [section, themeList] of Object.entries(SECTIONS_UI)) {
  uiOut += `      <div class="theme-section-label">${escHtml(section)}</div>\n`;
  for (const { key, label } of themeList) {
    const checked = DEFAULT_CHECKED.has(key) ? ' checked' : '';
    uiOut += `      <label><input type="checkbox" value="${escHtml(key)}"${checked} onchange="updatePreview()"> ${escHtml(label)}</label>\n`;
  }
}

const snippetPath = path.join(__dirname, 'public', 'themes-snippet.html');
fs.writeFileSync(snippetPath, uiOut, 'utf8');
console.log(`✓ Wrote ${snippetPath}`);

// ── Generate the full public/index.html ───────────────────────────────────────
let themesHtml = '';
for (const [section, themeList] of Object.entries(SECTIONS_UI)) {
  themesHtml += `
      <details class="theme-section">
        <summary class="theme-section-summary">
          <span>${escHtml(section)}</span>
          <span class="sec-count">${themeList.length}</span>
        </summary>
        <div class="theme-section-body">
          <div class="sec-actions">
            <button type="button" onclick="secAll(this)">All</button>
            <button type="button" onclick="secNone(this)">None</button>
          </div>\n`;
  for (const { key, label } of themeList) {
    const checked = DEFAULT_CHECKED.has(key) ? ' checked' : '';
    themesHtml += `          <label><input type="checkbox" value="${escHtml(key)}"${checked} onchange="updatePreview()"> ${escHtml(label)}</label>\n`;
  }
  themesHtml += `        </div>\n      </details>\n`;
}

const indexHtml = buildIndexHtml(themesHtml);
const indexPath = path.join(__dirname, 'public', 'index.html');
fs.writeFileSync(indexPath, indexHtml, 'utf8');
console.log(`✓ Wrote ${indexPath} (${indexHtml.length} bytes)`);

function buildIndexHtml(themesHtml) {
return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<meta http-equiv="Pragma" content="no-cache">
<title>The Iconotheca</title>
<script>
(function(){
  function stripLegacyResultsCountUi(){
    var sel=document.getElementById('countSelect');
    if(!sel)return;
    var p=sel.parentElement;
    if(p&&p.tagName==='DIV') p.remove();
    else sel.remove();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',stripLegacyResultsCountUi);
  else stripLegacyResultsCountUi();
})();
</script>
<link rel="icon" href="/logo.png" type="image/png">
<link rel="preconnect" href="https://www.artic.edu" crossorigin>
<link rel="preconnect" href="https://iiif.wellcomecollection.org" crossorigin>
<link rel="preconnect" href="https://upload.wikimedia.org" crossorigin>
<link rel="preconnect" href="https://digital.bodleian.ox.ac.uk" crossorigin>
<link rel="preconnect" href="https://iiif.bodleian.ox.ac.uk" crossorigin>
<link rel="preconnect" href="https://data.getty.edu" crossorigin>
<link rel="preconnect" href="https://media.getty.edu" crossorigin>
<link rel="preconnect" href="https://collections.library.yale.edu" crossorigin>
<link rel="preconnect" href="https://data.artmuseum.princeton.edu" crossorigin>
<link rel="preconnect" href="https://media.artmuseum.princeton.edu" crossorigin>
<link rel="preconnect" href="https://data.ng.ac.uk" crossorigin>
<link rel="preconnect" href="https://media.ng-london.org.uk" crossorigin>
<link rel="preconnect" href="https://media.tate.org.uk" crossorigin>
<link rel="preconnect" href="https://www.brooklynmuseum.org" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,600;1,300;1,400;1,600&family=Cormorant+SC:wght@300;400;600&family=IM+Fell+English:ital@0;1&display=swap" rel="stylesheet">
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{
  --black:#0a0908;--black2:#111010;--black3:#1a1917;
  --gold:#b8962e;--gold2:#d4af50;--gold3:#e8cc78;
  --goldfaint:rgba(184,150,46,0.12);--goldrule:rgba(184,150,46,0.25);
  --parch:#e8dfc8;--parch2:#c8bfa8;--parch3:#8a7e68;
  --ui-chip-font:12px;--ui-micro-font:12px;--ui-section-font:11px;
}
html{background:var(--black);zoom:1.1}
body{background:var(--black);color:var(--parch);font-family:'Cormorant Garamond',Georgia,serif;font-size:18px;line-height:1.7;min-height:100vh}
body::before{content:'';position:fixed;inset:0;background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E");pointer-events:none;z-index:1000;opacity:0.35}
.wrap{max-width:1280px;margin:0 auto;padding:0 32px 120px}
/* masthead */
.masthead{padding:48px 0 36px;border-bottom:1px solid var(--goldrule);margin-bottom:40px;position:relative}
.masthead-logo{position:absolute;top:50%;right:0;transform:translateY(-50%);width:clamp(90px,10vw,140px);opacity:0.9}
@media(max-width:600px){.masthead-logo{width:72px;top:16px;transform:none}}
.title-eyebrow{font-family:'Cormorant SC',serif;font-size:7px;font-weight:300;letter-spacing:.32em;color:var(--gold);text-transform:uppercase;display:block;margin-bottom:6px}
.title-main{font-family:'Cormorant SC',serif;font-size:clamp(40px,7vw,86px);font-weight:300;color:var(--parch);letter-spacing:.05em;line-height:.9;display:block}
.title-main em{font-family:'IM Fell English',serif;font-style:italic;color:var(--gold2);font-weight:400}
.title-sub{font-family:'Cormorant Garamond',serif;font-style:italic;font-size:15px;color:var(--parch3);letter-spacing:.04em;margin-top:14px;display:block}
.site-nav{display:flex;gap:22px;margin-top:22px;flex-wrap:wrap;font-family:'Cormorant SC',serif;font-size:10px;letter-spacing:.28em;text-transform:uppercase}
.site-nav a{color:var(--parch2);text-decoration:none;border-bottom:1px solid transparent;padding-bottom:2px;transition:color .15s,border-color .15s}
.site-nav a:hover{color:var(--gold2);border-bottom-color:var(--goldrule)}
.site-nav a.site-nav-active{color:var(--gold);border-bottom-color:var(--goldrule)}
/* layout */
.controls{display:grid;grid-template-columns:1fr 260px;gap:40px;margin-bottom:28px;align-items:start}
@media(max-width:800px){.controls{grid-template-columns:1fr}}
.control-label{font-family:'Cormorant SC',serif;font-size:11px;font-weight:400;letter-spacing:.28em;color:var(--gold);text-transform:uppercase;display:block;margin-bottom:12px}
.ui-micro-btn{font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.15em;background:transparent;border:1px solid var(--goldrule);color:var(--gold);padding:3px 8px;cursor:pointer;transition:border-color .15s,color .15s}
.ui-micro-btn:hover{border-color:var(--gold2);color:var(--gold2)}
.ui-micro-btn.ui-micro-btn-muted{color:var(--parch2)}
/* theme sections */
.themes-panel{border:1px solid var(--goldrule);padding:4px 0}
.theme-section{border-bottom:1px solid var(--goldrule)}
.theme-section:last-child{border-bottom:none}
.theme-section-summary{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;cursor:pointer;list-style:none;font-family:'Cormorant SC',serif;font-size:var(--ui-section-font);font-weight:400;letter-spacing:.28em;text-transform:uppercase;color:var(--gold);background:var(--black2);user-select:none}
.theme-section-summary::-webkit-details-marker{display:none}
.theme-section-summary::before{content:'\\25B6';font-size:9px;margin-right:8px;transition:transform .2s;color:var(--goldrule)}
details[open] .theme-section-summary::before{transform:rotate(90deg);color:var(--gold)}
.sec-count{font-size:11px;color:var(--parch2);margin-left:auto;font-family:'Cormorant Garamond',serif;letter-spacing:.05em}
.theme-section-body{padding:8px 12px 12px;background:var(--black3);display:flex;flex-wrap:wrap;gap:6px}
.sec-actions{width:100%;display:flex;gap:6px;margin-bottom:6px}
.sec-actions button{font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.15em;background:transparent;border:1px solid var(--goldrule);color:var(--gold);padding:2px 7px;cursor:pointer}
.sec-actions button:hover{border-color:var(--gold2);color:var(--gold2)}
.theme-section-body label{font-family:'Cormorant Garamond',Georgia,serif;font-size:var(--ui-chip-font);font-weight:400;letter-spacing:.04em;padding:5px 11px;border:1px solid var(--goldrule);color:var(--parch);background:transparent;cursor:pointer;transition:all .15s;user-select:none;white-space:normal;max-width:280px;line-height:1.35}
.theme-section-body label:hover{border-color:var(--gold2);color:var(--parch);background:var(--goldfaint)}
.theme-section-body label:has(input:checked){border-color:var(--gold);color:var(--gold2);background:var(--goldfaint)}
.theme-section-body input[type=checkbox]{display:none}
/* right panel */
.right-panel{display:flex;flex-direction:column;gap:14px;position:sticky;top:20px}
select{width:100%;background:var(--black2);border:1px solid var(--goldrule);border-top:2px solid var(--gold);color:var(--parch);font-family:'Cormorant Garamond',serif;font-size:16px;padding:10px 14px;outline:none;cursor:pointer;appearance:none;transition:border-color .15s}
select:hover,select:focus{border-color:var(--gold2)}
.archive-panel-wrap{max-height:min(520px,70vh);overflow-y:auto;border:1px solid var(--goldrule);padding:8px 10px 12px;background:var(--black2);scrollbar-width:thin;scrollbar-color:var(--goldrule) var(--black3)}
.archive-toolbar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.archive-toolbar button{font-family:'Cormorant SC',serif;font-size:var(--ui-micro-font);letter-spacing:.1em;background:transparent;border:1px solid var(--goldrule);color:var(--gold);padding:4px 10px;cursor:pointer}
.archive-toolbar button:hover{border-color:var(--gold2);color:var(--gold2)}
.archive-group{margin-bottom:10px}
.archive-group-title{font-family:'Cormorant SC',serif;font-size:11px;letter-spacing:.22em;color:var(--gold);text-transform:uppercase;margin-bottom:6px}
.archive-toggles{display:flex;flex-wrap:wrap;gap:6px}
.archive-toggle{display:none}
.archive-chip{display:inline-block;font-family:'Cormorant Garamond',Georgia,serif;font-size:var(--ui-chip-font);letter-spacing:.03em;padding:5px 11px;border:1px solid var(--goldrule);color:var(--parch2);cursor:pointer;user-select:none;transition:all .15s;border-radius:2px;line-height:1.35}
.archive-toggle:checked+.archive-chip{border-color:var(--gold);color:var(--gold2);background:var(--goldfaint)}
.archive-chip:hover{border-color:var(--gold2);color:var(--parch)}
.archive-mode-row{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;align-items:center}
.archive-mode-btn{font-family:'Cormorant SC',serif;font-size:var(--ui-micro-font);font-weight:400;letter-spacing:.12em;background:transparent;border:1px solid var(--goldrule);color:var(--gold);padding:4px 10px;cursor:pointer;transition:border-color .15s,color .15s,background .15s;user-select:none;display:inline-block;text-align:center;line-height:1.4}
.archive-mode-btn:hover{border-color:var(--gold2);color:var(--gold2)}
.archive-mode-btn:has(input:checked){border-color:var(--gold);color:var(--gold2);background:var(--goldfaint)}
.archive-mode-btn:has(input:focus-visible){outline:1px solid var(--gold2);outline-offset:2px}
.archive-mode-btn input[type=radio]{display:none}
.archive-quick-wrap{margin-bottom:4px}
.archive-custom-wrap{margin-top:2px}
#archivePickHint{font-family:'Cormorant Garamond',serif;font-size:12px;color:var(--parch2);margin-top:6px;font-style:italic}
.invoke{width:100%;padding:13px 20px;background:var(--gold);border:none;color:var(--black);font-family:'Cormorant SC',serif;font-size:11px;font-weight:600;letter-spacing:.3em;text-transform:uppercase;cursor:pointer;transition:background .15s;display:block}
.invoke:hover{background:var(--gold3)}
.invoke:disabled{background:var(--black3);color:var(--parch3);cursor:not-allowed;border:1px solid var(--goldrule)}
/* Search button stop-state (same button, never hidden) */
.discover-stop-state{width:100%;padding:10px 16px;background:transparent;border:1px solid var(--goldrule);color:var(--parch2);font-family:'Cormorant SC',serif;font-size:10px;letter-spacing:.2em;text-transform:uppercase;cursor:pointer;border-radius:1px}
.discover-stop-state:hover{border-color:var(--gold2);color:var(--parch);background:var(--goldfaint)}
/* status */
.statusbar{border-top:1px solid var(--goldrule);border-bottom:1px solid var(--goldrule);padding:10px 0;margin-bottom:36px;display:flex;flex-direction:column;align-items:stretch;gap:10px;min-height:40px}
.statusbar-main{display:flex;align-items:center;gap:12px;flex-wrap:wrap;flex-shrink:0}
.spinner{width:11px;height:11px;border:1.5px solid var(--goldrule);border-top-color:var(--gold);border-radius:50%;animation:spin .7s linear infinite;display:none;flex-shrink:0}
.spinner.on{display:block}
@keyframes spin{to{transform:rotate(360deg)}}
.status-stack{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.status-head-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px 20px;width:100%;flex-wrap:wrap}
#statusTxt{font-family:'Cormorant SC',serif;font-size:12px;letter-spacing:.22em;color:var(--parch2);flex:1;min-width:0}
#searchMeta{font-family:'Cormorant Garamond',serif;font-size:12px;color:var(--parch2);letter-spacing:.04em;line-height:1.4;min-height:1.2em;text-align:right;white-space:nowrap;flex-shrink:0}
#searchTermTicker{font-family:'Cormorant Garamond',serif;font-size:12px;color:var(--gold);letter-spacing:.03em;line-height:1.45;width:100%;min-height:1.35em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:opacity .12s ease}
#searchSourceCounts{font-family:'Cormorant Garamond',serif;font-size:10px;color:var(--gold2);letter-spacing:.03em;line-height:1.5;width:100%;word-break:break-word}
.search-meta:empty,.search-term-ticker:empty,.search-source-counts:empty{display:none}
#logLine.search-log{font-style:italic;font-size:11px;color:var(--parch2);line-height:1.45;white-space:pre-wrap;width:100%;min-height:1.4em;max-height:min(320px,42vh);overflow-y:auto;text-align:left;scrollbar-width:thin;scrollbar-color:var(--goldrule) var(--black2)}
.search-debug-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px}
.search-debug-toggle{font-family:'Cormorant Garamond',serif;font-size:12px;color:var(--parch2);letter-spacing:.04em;cursor:pointer;user-select:none}
.search-debug-details{width:100%;margin-bottom:28px;border:1px solid var(--goldrule);padding:10px 12px;background:var(--black2)}
.search-debug-details summary{font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.2em;color:var(--gold);cursor:pointer;user-select:none}
.search-debug-summary{font-family:'Cormorant Garamond',serif;font-size:10px;color:var(--parch2);line-height:1.5;margin-top:10px;overflow-x:auto}
.search-debug-summary table{border-collapse:collapse;width:100%;max-width:100%}
.search-debug-summary td,.search-debug-summary th{border:1px solid var(--goldrule);padding:4px 6px;text-align:left;font-variant-numeric:tabular-nums}
.search-debug-actions{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.search-debug-btn{font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.15em;background:transparent;border:1px solid var(--goldrule);color:var(--gold);padding:5px 10px;cursor:pointer}
.search-debug-btn:hover{border-color:var(--gold2);color:var(--gold2)}
.search-debug-live{font-family:ui-monospace,monospace;font-size:9px;color:var(--parch3);line-height:1.4;max-height:min(160px,28vh);overflow-y:auto;white-space:pre-wrap;word-break:break-word;margin-top:8px;padding:8px;border:1px solid var(--goldrule);background:var(--black3)}
.search-debug-subh{margin:10px 0 4px;font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.15em;color:var(--gold)}
.search-debug-tracepre{font-size:9px;white-space:pre-wrap;word-break:break-word;max-height:140px;overflow:auto;margin:0}
/* grid */
.results-header{font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.4em;color:var(--gold);margin-bottom:20px;display:flex;align-items:center;gap:16px}
.results-header::before,.results-header::after{content:'';flex:1;height:1px;background:var(--goldrule)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:2px}
.card{background:var(--black2);display:flex;flex-direction:column;animation:fadeUp .4s ease both;border:1px solid transparent;transition:border-color .2s}
.card:hover{border-color:var(--goldrule)}
@keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
.cimg{width:100%;aspect-ratio:4/3;overflow:hidden;background:var(--black3);position:relative}
.cimg img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s ease;cursor:pointer}
.card:hover .cimg img{transform:scale(1.03)}
.cimg-ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--goldrule);font-size:28px}
.cimg.cimg--tap{cursor:pointer}
.cbody{padding:15px 17px 17px;display:flex;flex-direction:column;flex:1;min-height:0}
.cbody-detail{cursor:pointer;flex:1;display:flex;flex-direction:column;min-height:0;text-align:left;border-radius:2px;transition:background .15s;margin-bottom:13px}
.cbody-detail:hover{background:rgba(212,175,55,0.06)}
.cbody-detail:focus{outline:1px solid var(--goldrule);outline-offset:2px}
.csource{font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.25em;color:var(--gold);margin-bottom:5px}
.ctheme{font-size:11px;color:var(--parch2);font-style:italic;letter-spacing:.04em}
.ctitle{font-family:'Cormorant Garamond',serif;font-size:15px;font-weight:600;color:var(--parch);line-height:1.35;margin-bottom:3px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;word-break:break-word}
.cmeta{font-style:italic;font-size:13px;color:var(--parch2);margin-bottom:6px;flex-shrink:0}
.cdesc{font-size:13px;color:var(--parch2);line-height:1.55;margin:0;min-height:0;flex-shrink:1;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden;word-break:break-word;overflow-wrap:anywhere;max-height:calc(1.55em * 3 + 2px)}
.cbtns{display:flex;gap:6px;margin-top:auto}
.bdl,.bsrc{flex:1;padding:7px;font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.2em;text-align:center;text-decoration:none;display:block;transition:all .15s;text-transform:uppercase}
.bdl{background:var(--gold);color:var(--black);border:1px solid var(--gold)}
.bdl:hover{background:var(--gold3)}
.bsrc{background:transparent;color:var(--parch3);border:1px solid var(--goldrule)}
.bsrc:hover{border-color:var(--gold2);color:var(--parch)}
.bsave{width:36px;flex-shrink:0;padding:7px;background:transparent;border:1px solid var(--goldrule);color:var(--parch3);cursor:pointer;font-size:15px;transition:all .15s;display:flex;align-items:center;justify-content:center}
.bsave:hover{border-color:var(--gold2);color:var(--gold2)}
.bsave.saved{border-color:var(--gold);color:var(--gold);background:var(--goldfaint)}
/* lightbox */
.lb{position:fixed;inset:0;background:rgba(10,9,8,0.96);z-index:2000;display:none;align-items:center;justify-content:center;padding:24px;backdrop-filter:blur(4px)}
.lb.open{display:flex}
.lb-inner{display:grid;grid-template-columns:1fr 340px;max-width:1200px;width:100%;max-height:90vh;background:var(--black2);border:1px solid var(--goldrule);overflow:hidden}
.lb-img{background:var(--black3);display:flex;align-items:center;justify-content:center;overflow:hidden;max-height:90vh;position:relative}
.lb-img img{max-width:100%;max-height:90vh;object-fit:contain;display:block}
.lb-img.lb-img--embed{flex-direction:column;align-items:stretch;justify-content:flex-start;padding:0;overflow:auto}
.lb-embed{width:100%;min-height:400px;height:min(72vh,720px);border:0;background:#111;flex-shrink:0;display:block}
.lb-embed[hidden]{display:none!important}
.lb-meta{padding:32px;overflow-y:auto;display:flex;flex-direction:column;border-left:1px solid var(--goldrule)}
.lb-src{font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.25em;color:var(--gold);margin-bottom:16px}
.lb-title{font-family:'Cormorant Garamond',serif;font-size:22px;font-weight:600;color:var(--parch);line-height:1.3;margin-bottom:8px}
.lb-artist{font-style:italic;font-size:15px;color:var(--parch3);margin-bottom:20px}
.lb-desc{font-size:13px;color:var(--parch2);line-height:1.7;flex:1;min-height:0;margin-bottom:24px;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere}
.lb-btns{display:flex;flex-direction:column;gap:8px;margin-top:auto}
.lb-dl{padding:11px;background:var(--gold);color:var(--black);font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.25em;text-align:center;text-decoration:none;display:block;transition:background .15s}
.lb-dl:hover{background:var(--gold3)}
.lb-archive{padding:11px;background:transparent;color:var(--parch3);font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.25em;text-align:center;text-decoration:none;display:block;border:1px solid var(--goldrule);transition:all .15s}
.lb-archive:hover{border-color:var(--gold2);color:var(--parch)}
.lb-save-btn{padding:11px;background:transparent;color:var(--parch3);font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.25em;text-align:center;border:1px solid var(--goldrule);cursor:pointer;transition:all .15s}
.lb-save-btn:hover,.lb-save-btn.saved{border-color:var(--gold);color:var(--gold);background:var(--goldfaint)}
.lb-close{position:absolute;top:20px;right:24px;background:none;border:none;color:var(--parch3);font-size:24px;cursor:pointer;z-index:2001;font-family:serif;transition:color .15s;line-height:1}
.lb-close:hover{color:var(--parch)}
@media(max-width:760px){.lb-inner{grid-template-columns:1fr}.lb-img{max-height:50vh}.grid{grid-template-columns:1fr}}
/* collection */
.coll-toggle{position:fixed;bottom:28px;right:28px;background:var(--gold);border:none;color:var(--black);font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.25em;padding:12px 18px;cursor:pointer;z-index:1500;transition:background .15s;display:flex;align-items:center;gap:8px}
.coll-toggle:hover{background:var(--gold3)}
.coll-badge{background:var(--black);color:var(--gold);border-radius:50%;width:18px;height:18px;font-size:10px;display:flex;align-items:center;justify-content:center;font-weight:600}
.coll-panel{position:fixed;right:0;top:0;bottom:0;width:400px;background:var(--black2);border-left:1px solid var(--goldrule);z-index:1600;transform:translateX(100%);transition:transform .3s ease;display:flex;flex-direction:column;overflow:hidden}
.coll-panel.open{transform:translateX(0)}
.coll-head{padding:24px;border-bottom:1px solid var(--goldrule);display:flex;align-items:center;justify-content:space-between;flex-shrink:0}
.coll-head-title{font-family:'Cormorant SC',serif;font-size:11px;letter-spacing:.3em;color:var(--gold)}
.coll-head-btns{display:flex;gap:8px}
.coll-action{background:transparent;border:1px solid var(--goldrule);color:var(--parch3);font-family:'Cormorant SC',serif;font-size:8px;letter-spacing:.2em;padding:6px 10px;cursor:pointer;transition:all .15s}
.coll-action:hover{border-color:var(--gold2);color:var(--parch)}
.coll-close{background:none;border:none;color:var(--parch3);font-size:20px;cursor:pointer;padding:0 4px;line-height:1}
.coll-grid{flex:1;overflow-y:auto;padding:16px;display:grid;grid-template-columns:1fr 1fr;gap:8px;align-content:start}
.coll-item{position:relative;cursor:pointer;border:1px solid transparent;transition:border-color .15s}
.coll-item:hover{border-color:var(--goldrule)}
.coll-item img{width:100%;height:120px;object-fit:cover;display:block;background:var(--black3)}
.coll-item-title{font-family:'Cormorant Garamond',serif;font-size:11px;color:var(--parch2);padding:5px 7px;line-height:1.3;background:var(--black2)}
.coll-item-remove{position:absolute;top:4px;right:4px;background:rgba(10,9,8,0.8);border:none;color:var(--parch3);width:20px;height:20px;cursor:pointer;font-size:12px;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .15s}
.coll-item:hover .coll-item-remove{opacity:1}
.coll-empty{grid-column:1/-1;text-align:center;color:var(--parch3);font-style:italic;font-size:14px;padding:40px 0}
/* back to top (logo) — left side so it does not cover Collection (bottom-right) */
.scroll-top-btn{
  position:fixed;left:24px;bottom:24px;z-index:1490;
  width:56px;height:56px;padding:0;margin:0;
  border:1px solid var(--goldrule);border-radius:50%;
  background:var(--black2);cursor:pointer;
  box-shadow:0 4px 20px rgba(0,0,0,.35);
  display:flex;align-items:center;justify-content:center;
  opacity:0;visibility:hidden;pointer-events:none;
  transform:translateY(10px);
  transition:opacity .28s ease,visibility .28s,transform .28s ease,border-color .15s,box-shadow .15s;
}
.scroll-top-btn.scroll-top-btn--visible{opacity:1;visibility:visible;pointer-events:auto;transform:translateY(0)}
.scroll-top-btn:hover{border-color:var(--gold2);box-shadow:0 6px 24px rgba(0,0,0,.45)}
.scroll-top-btn:focus-visible{outline:2px solid var(--gold2);outline-offset:3px}
.scroll-top-btn img{width:34px;height:auto;display:block;opacity:.95}
@media(max-width:600px){
  .scroll-top-btn{left:14px;bottom:14px;width:48px;height:48px}
  .scroll-top-btn img{width:28px}
}
/* curated mood bundles */
.discover-mood{margin-top:4px;padding-top:14px;border-top:1px solid var(--goldrule)}
.discover-mood-hint{font-family:'Cormorant Garamond',serif;font-size:12px;color:var(--parch2);line-height:1.45;margin:0 0 12px;letter-spacing:.02em}
#bundlesRow{margin-bottom:8px}
.daily-discovery-btn{width:100%;padding:10px 14px;margin-top:2px;background:transparent;border:1px solid var(--goldrule);color:var(--parch2);font-family:'Cormorant SC',serif;font-size:12px;letter-spacing:.16em;cursor:pointer;transition:all .15s;border-radius:1px}
.daily-discovery-btn:hover{border-color:var(--gold2);color:var(--parch);background:var(--goldfaint)}
/* toolbar */
.results-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:20px;flex-wrap:wrap}
.results-toolbar .results-header{margin-bottom:0;flex:1}
.tool-btn{background:transparent;border:1px solid var(--goldrule);color:var(--parch2);font-family:'Cormorant SC',serif;font-size:12px;letter-spacing:.14em;padding:6px 12px;cursor:pointer;transition:all .15s;white-space:nowrap}
.tool-btn:hover{border-color:var(--gold2);color:var(--parch)}
/* selected count pill */
.sel-count{font-family:'Cormorant SC',serif;font-size:11px;letter-spacing:.14em;color:var(--parch2);margin-left:4px}
/* mosaic — random API, dense grid */
.view-mosaic{padding:8px 0 48px;margin-left:-32px;margin-right:-32px;padding-left:32px;padding-right:32px;width:calc(100% + 64px);box-sizing:border-box}
@media(max-width:600px){.view-mosaic{margin-left:-16px;margin-right:-16px;padding-left:16px;padding-right:16px;width:calc(100% + 32px)}}
.mosaic-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;margin-bottom:14px}
.mosaic-toolbar button{font-family:'Cormorant SC',serif;font-size:9px;letter-spacing:.2em;background:transparent;border:1px solid var(--goldrule);color:var(--gold);padding:8px 16px;cursor:pointer;transition:all .15s}
.mosaic-toolbar button:hover{border-color:var(--gold2);color:var(--gold2)}
.mosaic-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;align-items:stretch;width:100%}
@media(min-width:900px){.mosaic-grid{grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}}
.mosaic-cell{position:relative;aspect-ratio:1;overflow:hidden;background:var(--black3);padding:0;border:none;margin:0;cursor:pointer;display:block;width:100%;animation:mosaicIn .38s ease both}
.mosaic-cell:focus-visible{outline:2px solid var(--gold2);outline-offset:2px}
.mosaic-cell img{width:100%;height:100%;object-fit:cover;display:block}
@keyframes mosaicIn{from{opacity:0;transform:scale(0.94)}to{opacity:1;transform:scale(1)}}
.mosaic-skeleton{
  position:relative;cursor:default;pointer-events:none;border:1px solid rgba(184,150,46,.18);
  box-sizing:border-box;overflow:hidden;
  background:radial-gradient(ellipse 85% 85% at 50% 50%, rgba(28,22,38,.95) 0%, var(--black2) 72%);
}
.mosaic-skeleton::before{
  content:'';position:absolute;left:50%;top:50%;width:140%;height:140%;margin:-70% 0 0 -70%;z-index:0;
  background:conic-gradient(from 0deg at 50% 50%,
    transparent 0deg,
    rgba(200,170,120,.04) 55deg,
    rgba(230,210,150,.14) 110deg,
    rgba(160,120,200,.06) 200deg,
    transparent 300deg,
    transparent 360deg);
  animation:mosaicSkelTurn 14s linear infinite;
  pointer-events:none;
}
.mosaic-skeleton::after{
  content:'';position:absolute;inset:0;z-index:1;
  background:
    radial-gradient(ellipse 50% 50% at 50% 50%, rgba(255,235,190,.22) 0%, rgba(184,150,70,.06) 35%, transparent 70%);
  animation:mosaicSkelAura 3.2s ease-in-out infinite;
  will-change:transform,opacity;
}
@keyframes mosaicSkelTurn{
  to{transform:rotate(360deg)}
}
@keyframes mosaicSkelAura{
  0%,100%{transform:scale(.72);opacity:.55}
  50%{transform:scale(1.18);opacity:1}
}
@media (prefers-reduced-motion:reduce){
  .mosaic-skeleton::before{animation:none;opacity:.4}
  .mosaic-skeleton::after{animation:none;opacity:.45;transform:none}
}
.mosaic-error{text-align:center;color:var(--parch3);font-style:italic;margin-top:12px;max-width:40em}
/* Search-grid loading skeleton — card-shaped: animated image area + text lines */
.card-skeleton{background:var(--black2);border:1px solid rgba(184,150,46,.12);display:flex;flex-direction:column;pointer-events:none;user-select:none}
.card-skeleton .csk-img{width:100%;aspect-ratio:4/3;position:relative;overflow:hidden;background:radial-gradient(ellipse 85% 85% at 50% 50%,rgba(28,22,38,.95) 0%,var(--black3) 72%)}
.card-skeleton .csk-img::before{
  content:'';position:absolute;left:50%;top:50%;
  width:220%;aspect-ratio:1;z-index:0;
  background:conic-gradient(from 0deg at 50% 50%,transparent 0deg,rgba(200,170,120,.04) 55deg,rgba(230,210,150,.14) 110deg,rgba(160,120,200,.06) 200deg,transparent 300deg,transparent 360deg);
  animation:cskSkelTurn 14s linear infinite;pointer-events:none;
}
@keyframes cskSkelTurn{
  from{transform:translate(-50%,-50%) rotate(0deg)}
  to{transform:translate(-50%,-50%) rotate(360deg)}
}
.card-skeleton .csk-img::after{
  content:'';position:absolute;inset:0;z-index:1;
  background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(255,235,190,.22) 0%,rgba(184,150,70,.06) 35%,transparent 70%);
  animation:mosaicSkelAura 3.2s ease-in-out infinite;will-change:transform,opacity;
}
.card-skeleton .csk-body{padding:14px 16px 16px;display:flex;flex-direction:column;gap:8px}
.card-skeleton .csk-line{height:8px;border-radius:3px;background:rgba(184,150,46,.18);animation:cskLinePulse 2.2s ease-in-out infinite}
.card-skeleton .csk-line.w40{width:40%}.card-skeleton .csk-line.w70{width:70%}.card-skeleton .csk-line.w55{width:55%}.card-skeleton .csk-line.w30{width:30%}
.card-skeleton .csk-line:nth-child(2){animation-delay:.3s}.card-skeleton .csk-line:nth-child(3){animation-delay:.6s;margin-top:4px}.card-skeleton .csk-line:nth-child(4){animation-delay:.9s}
@keyframes cskLinePulse{0%,100%{opacity:.35}50%{opacity:.75}}
@media(prefers-reduced-motion:reduce){.card-skeleton .csk-img::before,.card-skeleton .csk-img::after{animation:none;opacity:.35}.card-skeleton .csk-line{animation:none;opacity:.4}}
</style>
</head>
<body>
<div class="wrap">

<header class="masthead">
  <img src="/logo.png" alt="Iconotheca" class="masthead-logo">
  <span class="title-eyebrow">A Treasury of Public Domain Images</span>
  <span class="title-main">The <em>Iconotheca</em></span>
  <span class="title-sub">Unearth the world&#8217;s hidden wonders.</span>
  <nav class="site-nav" aria-label="Site">
    <a href="#" id="navDiscover" class="site-nav-active" onclick="return showAppView('discover');">Discover</a>
    <a href="#" id="navMosaic" onclick="return showAppView('mosaic');">Mosaic</a>
    <a href="/shop.html">Shop</a>
  </nav>
</header>

<div id="viewDiscover">
<div class="controls">
  <div>
    <div style="display:flex;align-items:baseline;gap:12px;margin-bottom:10px;">
      <span class="control-label" style="margin-bottom:0">Thematic Parameters</span>
      <span class="sel-count" id="selCount"></span>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
      <button type="button" class="ui-micro-btn" onclick="selectAllThemes()">Select All</button>
      <button type="button" class="ui-micro-btn" onclick="selectNoneThemes()">Select None</button>
      <button type="button" class="ui-micro-btn ui-micro-btn-muted" onclick="resetAllFilters()">&#8635; Reset</button>
    </div>
    <div class="themes-panel" id="themesPanel">
${themesHtml}
    </div>
  </div>

  <div class="right-panel">
    <div>
      <span class="control-label">Archives</span>
      <div class="archive-mode-row" role="radiogroup" aria-label="Archive selection mode">
        <label class="archive-mode-btn"><input type="radio" name="archiveMode" id="archiveModeQuick" value="quick" checked onchange="onArchiveModeChange()"> Quick list</label>
        <label class="archive-mode-btn"><input type="radio" name="archiveMode" id="archiveModeCustom" value="custom" onchange="onArchiveModeChange()"> Custom</label>
      </div>
      <div class="archive-quick-wrap" id="archiveQuickWrap">
        <select id="sourceSelect" aria-label="Archives to search (not number of images)" onchange="onQuickArchiveChange()">
          <option value="all" selected>All Archives</option>
          <optgroup label="Museums">
            <option value="met">Metropolitan Museum</option>
            <option value="chicago">Art Institute of Chicago</option>
            <option value="cleveland">Cleveland Museum of Art</option>
            <option value="harvard">Harvard Art Museums</option>
            <option value="rijks">Rijksmuseum</option>
            <option value="nga">National Gallery of Art</option>
            <option value="smithsonian">Smithsonian Institution</option>
            <option value="mia">Minneapolis Institute of Art</option>
            <option value="mfa">MFA Boston (Wikimedia Commons)</option>
            <option value="smk">SMK National Gallery of Denmark</option>
            <option value="walters">Walters Art Museum</option>
            <option value="vatican">Vatican Museums (catalogue)</option>
          </optgroup>
          <optgroup label="Libraries &amp; Aggregators">
            <option value="wellcome">Wellcome Collection</option>
            <option value="dpla">DPLA</option>
            <option value="europeana">Europeana</option>
            <option value="wikimedia">Wikimedia Commons</option>
            <option value="flickr">Flickr Commons</option>
            <option value="dllm">CrossAsia DLLM (Lao Manuscripts)</option>
            <option value="archive">Internet Archive</option>
            <option value="openverse">Openverse</option>
            <option value="bhl">BHL / Open Library</option>
            <option value="brooklyn">Brooklyn Museum</option>
            <option value="nypl">NYPL Digital Collections</option>
            <option value="getty">J. Paul Getty Museum</option>
            <option value="britishmuseum">British Museum (via Getty)</option>
            <option value="princeton">Princeton University Art Museum</option>
            <option value="yale">Yale Library Digital Collections</option>
            <option value="bodleian">Digital Bodleian (Bodleian Libraries)</option>
            <option value="nationalgallery">National Gallery, London</option>
            <option value="tate">Tate (open data, 2014 snapshot)</option>
          </optgroup>
          <optgroup label="Specialist Collections">
            <option value="digitalnz">DigitalNZ (New Zealand)</option>
            <option value="tepapa">Te Papa Tongarewa</option>
            <option value="finna">Finna (Finnish Heritage)</option>
            <option value="risd">RISD Museum</option>
            <option value="sciencehistory">Science History Institute</option>
            <option value="polona">Polona (National Library of Poland)</option>
            <option value="gallica">Gallica (BnF)</option>
            <option value="bsb">Bayerische Staatsbibliothek</option>
            <option value="historypin">Historypin</option>
          </optgroup>
        </select>
      </div>
      <div class="archive-custom-wrap" id="archiveCustomWrap" hidden>
      <p class="archive-toolbar">
        <button type="button" onclick="selectAllArchives()">All</button>
        <button type="button" onclick="clearArchives()">None</button>
      </p>
      <div class="archive-panel-wrap" id="archivePanel">
        <div class="archive-group">
          <div class="archive-group-title">Museums</div>
          <div class="archive-toggles">
            <input type="checkbox" class="archive-toggle" id="arch-met" value="met" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-met">Metropolitan Museum</label>
            <input type="checkbox" class="archive-toggle" id="arch-chicago" value="chicago" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-chicago">Art Institute of Chicago</label>
            <input type="checkbox" class="archive-toggle" id="arch-cleveland" value="cleveland" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-cleveland">Cleveland Museum of Art</label>
            <input type="checkbox" class="archive-toggle" id="arch-harvard" value="harvard" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-harvard">Harvard Art Museums</label>
            <input type="checkbox" class="archive-toggle" id="arch-rijks" value="rijks" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-rijks">Rijksmuseum</label>
            <input type="checkbox" class="archive-toggle" id="arch-nga" value="nga" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-nga">National Gallery of Art</label>
            <input type="checkbox" class="archive-toggle" id="arch-nationalgallery" value="nationalgallery" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-nationalgallery">National Gallery, London</label>
            <input type="checkbox" class="archive-toggle" id="arch-tate" value="tate" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-tate">Tate (open data)</label>
            <input type="checkbox" class="archive-toggle" id="arch-smithsonian" value="smithsonian" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-smithsonian">Smithsonian Institution</label>
            <input type="checkbox" class="archive-toggle" id="arch-mia" value="mia" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-mia">Minneapolis Institute of Art</label>
            <input type="checkbox" class="archive-toggle" id="arch-mfa" value="mfa" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-mfa">MFA Boston (Commons)</label>
            <input type="checkbox" class="archive-toggle" id="arch-smk" value="smk" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-smk">SMK National Gallery of Denmark</label>
            <input type="checkbox" class="archive-toggle" id="arch-walters" value="walters" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-walters">Walters Art Museum</label>
            <input type="checkbox" class="archive-toggle" id="arch-vatican" value="vatican" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-vatican">Vatican Museums (catalogue)</label>
          </div>
        </div>
        <div class="archive-group">
          <div class="archive-group-title">Libraries &amp; Aggregators</div>
          <div class="archive-toggles">
            <input type="checkbox" class="archive-toggle" id="arch-wellcome" value="wellcome" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-wellcome">Wellcome Collection</label>
            <input type="checkbox" class="archive-toggle" id="arch-dpla" value="dpla" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-dpla">DPLA</label>
            <input type="checkbox" class="archive-toggle" id="arch-europeana" value="europeana" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-europeana">Europeana</label>
            <input type="checkbox" class="archive-toggle" id="arch-wikimedia" value="wikimedia" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-wikimedia">Wikimedia Commons</label>
            <input type="checkbox" class="archive-toggle" id="arch-flickr" value="flickr" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-flickr">Flickr Commons</label>
            <input type="checkbox" class="archive-toggle" id="arch-dllm" value="dllm" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-dllm">CrossAsia DLLM</label>
            <input type="checkbox" class="archive-toggle" id="arch-archive" value="archive" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-archive">Internet Archive</label>
            <input type="checkbox" class="archive-toggle" id="arch-openverse" value="openverse" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-openverse">Openverse</label>
            <input type="checkbox" class="archive-toggle" id="arch-bhl" value="bhl" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-bhl">BHL / Open Library</label>
            <input type="checkbox" class="archive-toggle" id="arch-brooklyn" value="brooklyn" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-brooklyn">Brooklyn Museum</label>
            <input type="checkbox" class="archive-toggle" id="arch-nypl" value="nypl" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-nypl">NYPL Digital Collections</label>
            <input type="checkbox" class="archive-toggle" id="arch-getty" value="getty" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-getty">J. Paul Getty Museum</label>
            <input type="checkbox" class="archive-toggle" id="arch-britishmuseum" value="britishmuseum" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-britishmuseum">British Museum (via Getty)</label>
            <input type="checkbox" class="archive-toggle" id="arch-princeton" value="princeton" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-princeton">Princeton University Art Museum</label>
            <input type="checkbox" class="archive-toggle" id="arch-yale" value="yale" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-yale">Yale Library Digital Collections</label>
            <input type="checkbox" class="archive-toggle" id="arch-bodleian" value="bodleian" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-bodleian">Digital Bodleian (Bodleian Libraries)</label>
          </div>
        </div>
        <div class="archive-group">
          <div class="archive-group-title">Specialist Collections</div>
          <div class="archive-toggles">
            <input type="checkbox" class="archive-toggle" id="arch-digitalnz" value="digitalnz" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-digitalnz">DigitalNZ</label>
            <input type="checkbox" class="archive-toggle" id="arch-tepapa" value="tepapa" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-tepapa">Te Papa</label>
            <input type="checkbox" class="archive-toggle" id="arch-finna" value="finna" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-finna">Finna</label>
            <input type="checkbox" class="archive-toggle" id="arch-risd" value="risd" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-risd">RISD Museum</label>
            <input type="checkbox" class="archive-toggle" id="arch-sciencehistory" value="sciencehistory" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-sciencehistory">Science History Institute</label>
            <input type="checkbox" class="archive-toggle" id="arch-polona" value="polona" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-polona">Polona</label>
            <input type="checkbox" class="archive-toggle" id="arch-gallica" value="gallica" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-gallica">Gallica (BnF)</label>
            <input type="checkbox" class="archive-toggle" id="arch-bsb" value="bsb" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-bsb">Bayerische Staatsbibliothek</label>
            <input type="checkbox" class="archive-toggle" id="arch-historypin" value="historypin" checked onchange="onArchiveChange()"><label class="archive-chip" for="arch-historypin">Historypin</label>
          </div>
        </div>
      </div>
      </div>
      <p id="archivePickHint">All archives</p>
    </div>
    <div class="discover-mood" aria-labelledby="discoverMoodLabel">
      <span class="control-label" id="discoverMoodLabel" style="margin-top:0">Curated moods</span>
      <p class="discover-mood-hint">Preset theme mixes—clears your selection and applies one bundle.</p>
      <select id="bundlesRow" aria-label="Curated mood" onchange="onBundleSelect(this)">
        <option value="">— select a mood —</option>
      </select>
      <button type="button" class="daily-discovery-btn" onclick="doDiscover()">&#10022; Daily discovery</button>
    </div>
    <button type="button" class="invoke" id="searchBtn" onclick="toggleDiscoverSearch()">Search the Archive</button>
  </div>
</div>

<div class="statusbar">
  <div class="statusbar-main">
    <div class="spinner" id="spinner"></div>
    <div class="status-stack">
      <div class="status-head-row">
        <span id="statusTxt">Ready.</span>
        <span id="searchMeta" class="search-meta" aria-live="polite"></span>
      </div>
      <span id="searchTermTicker" class="search-term-ticker" aria-live="polite"></span>
      <span id="searchSourceCounts" class="search-source-counts" aria-live="polite"></span>
    </div>
  </div>
  <div id="logLine" class="search-log" aria-live="polite"></div>
</div>

<div id="searchDebugSummary" style="display:none"></div>
<details id="searchDebugDetails" style="display:none">
  <div class="search-debug-actions">
    <button type="button" class="search-debug-btn" onclick="copySearchDebugJson()">Copy JSON</button>
    <button type="button" class="search-debug-btn" onclick="downloadSearchDebugJson()">Download JSON</button>
  </div>
  <pre id="searchDebugLive" class="search-debug-live" aria-label="Live search debug"></pre>
</details>

<div id="resultsSection"></div>
</div><!-- #viewDiscover -->

<div id="viewMosaic" class="view-mosaic" hidden>
  <div class="mosaic-toolbar">
    <button type="button" id="mosaicBtnPause" onclick="mosaicTogglePause()">Pause</button>
    <button type="button" onclick="mosaicClear()">Clear</button>
  </div>
  <div id="mosaicGrid" class="mosaic-grid" aria-live="polite" aria-label="Random images"></div>
  <p id="mosaicError" class="mosaic-error" hidden></p>
</div>

<!-- Collection -->
<button class="coll-toggle" onclick="toggleCollection()">
  &#10022; Collection <span class="coll-badge" id="collBadge">0</span>
</button>
<div class="coll-panel" id="collPanel">
  <div class="coll-head">
    <span class="coll-head-title">Saved Collection</span>
    <div class="coll-head-btns">
      <button class="coll-action" onclick="exportCSVCollection()">Export CSV</button>
      <button class="coll-action" onclick="clearCollection()">Clear All</button>
      <button class="coll-close" onclick="toggleCollection()">&times;</button>
    </div>
  </div>
  <div class="coll-grid" id="collGrid"></div>
</div>

<!-- Lightbox -->
<div class="lb" id="lightbox" onclick="closeLightbox(event)">
  <button class="lb-close" onclick="closeLightboxDirect()">&times;</button>
  <div class="lb-inner">
    <div class="lb-img" id="lbImgWrap">
      <iframe id="lbEmbed" class="lb-embed" hidden title="Book viewer" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
      <img id="lbImg" src="" alt="">
    </div>
    <div class="lb-meta">
      <div class="lb-src" id="lbSrc"></div>
      <div class="lb-title" id="lbTitle"></div>
      <div class="lb-artist" id="lbArtist"></div>
      <div class="lb-desc" id="lbDesc"></div>
      <div class="lb-btns">
        <a class="lb-dl" id="lbDl" href="" target="_blank" rel="noopener">Download Full Resolution</a>
        <a class="lb-archive" id="lbArchive" href="" target="_blank" rel="noopener">View in Archive</a>
        <button class="lb-save-btn" id="lbSaveBtn" onclick="lbToggleSave()">&#9825; Save to Collection</button>
      </div>
    </div>
  </div>
</div>

<button type="button" id="scrollTopBtn" class="scroll-top-btn" onclick="scrollToPageTop()" aria-label="Back to top" title="Back to top">
  <img src="/logo.png" alt="" width="72" height="72" decoding="async">
</button>

</div><!-- .wrap -->

<script src="search-diagnostics.js"></script>
<script src="mosaic-client-fallback.js"></script>
<script>
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function stripTagsToPlain(s){
  return String(s||'').replace(/<[^>]*>/g,' ').replace(/\\s+/g,' ').trim();
}
var CARD_DESC_PREVIEW_LEN=220;
function cardDescriptionPreview(raw){
  var t=stripTagsToPlain(raw);
  if(t.length>CARD_DESC_PREVIEW_LEN)t=t.slice(0,CARD_DESC_PREVIEW_LEN-1)+'\u2026';
  return esc(t);
}
function descriptionForLightbox(raw){
  var s=String(raw||'');
  s=s.replace(/<br\\s*\\/?>/gi,'\\n').replace(/<\\/p>/gi,'\\n').replace(/<\\/div>/gi,'\\n').replace(/<[^>]+>/g,'');
  return s.replace(/\\n{3,}/g,'\\n\\n').trim();
}
function imgReferrerPolicyAttr(w,thumb){
  var u=String(thumb||'');
  // Wikimedia hotlinking / tracking protection can yield blank tiles unless referrer is stripped.
  if(u.indexOf('upload.wikimedia.org')>=0 || u.indexOf('commons.wikimedia.org/wiki/Special:FilePath')>=0){
    return ' referrerpolicy="no-referrer"';
  }
  return ' referrerpolicy="strict-origin-when-cross-origin"';
}
function setLbImgReferrerPolicy(img,url){
  var u=String(url||'');
  if(u.indexOf('upload.wikimedia.org')>=0 || u.indexOf('commons.wikimedia.org/wiki/Special:FilePath')>=0){
    img.referrerPolicy='no-referrer';
    return;
  }
  img.referrerPolicy='strict-origin-when-cross-origin';
}
function setLightboxMedia(w){
  var wrap=document.getElementById('lbImgWrap');
  var img=document.getElementById('lbImg');
  var emb=document.getElementById('lbEmbed');
  if(!img||!emb||!wrap)return;
  var embedUrl=w&&w.embedUrl;
  if(embedUrl){
    emb.removeAttribute('hidden');
    emb.src=embedUrl;
    emb.setAttribute('title',(w.title||'Book viewer').replace(/"/g,''));
    img.removeAttribute('src');
    img.style.display='none';
    wrap.classList.add('lb-img--embed');
  }else{
    emb.setAttribute('hidden','');
    emb.src='';
    img.style.display='';
    var lbSrcUrl=(w&&w.downloadUrl)||(w&&w.thumbnailUrl)||'';
    setLbImgReferrerPolicy(img,lbSrcUrl);
    img.onload=function(){img.onload=null;img.onerror=null;};
    img.onerror=function(){
      img.onerror=null;
      if(w&&/^Europeana/i.test(String(w.source||''))&&w.thumbnailUrl&&lbSrcUrl!==w.thumbnailUrl){
        img.src=w.thumbnailUrl;
        return;
      }
    };
    img.src=lbSrcUrl;
    wrap.classList.remove('lb-img--embed');
  }
}
function setStatus(msg,loading){document.getElementById('statusTxt').textContent=msg;document.getElementById('spinner').classList.toggle('on',!!loading);}
var ARCHIVE_KEYS=['met','chicago','cleveland','harvard','rijks','nga','nationalgallery','tate','smithsonian','mia','mfa','smk','walters','vatican','wellcome','dpla','europeana','wikimedia','flickr','dllm','archive','openverse','bhl','brooklyn','nypl','getty','britishmuseum','princeton','yale','bodleian','digitalnz','tepapa','finna','risd','sciencehistory','polona','gallica','bsb','historypin'];
var ARCHIVE_LABELS={met:'Metropolitan Museum',chicago:'Art Institute of Chicago',cleveland:'Cleveland Museum of Art',harvard:'Harvard Art Museums',rijks:'Rijksmuseum',nga:'National Gallery of Art',nationalgallery:'National Gallery, London',tate:'Tate (open data)',smithsonian:'Smithsonian Institution',mia:'Minneapolis Institute of Art',mfa:'MFA Boston',smk:'SMK Denmark',walters:'Walters Art Museum',vatican:'Vatican Museums (catalogue)',wellcome:'Wellcome Collection',dpla:'DPLA',europeana:'Europeana',wikimedia:'Wikimedia Commons',flickr:'Flickr Commons',dllm:'CrossAsia DLLM (Lao Manuscripts)',archive:'Internet Archive',openverse:'Openverse',bhl:'BHL / Open Library',brooklyn:'Brooklyn Museum',nypl:'NYPL Digital Collections',getty:'J. Paul Getty Museum',britishmuseum:'British Museum (via Getty)',princeton:'Princeton University Art Museum',yale:'Yale Library Digital Collections',bodleian:'Digital Bodleian (Bodleian Libraries)',digitalnz:'DigitalNZ',tepapa:'Te Papa Tongarewa',finna:'Finna',risd:'RISD Museum',sciencehistory:'Science History Institute',polona:'Polona',gallica:'Gallica (BnF)',bsb:'Bayerische Staatsbibliothek',historypin:'Historypin'};
function isArchiveCustomMode(){
  var m=document.querySelector('input[name="archiveMode"]:checked');
  return m&&m.value==='custom';
}
function syncCheckboxesFromSelect(){
  var sel=document.getElementById('sourceSelect');
  if(!sel) return;
  var v=String(sel.value||'all').trim()||'all';
  document.querySelectorAll('.archive-toggle').forEach(function(cb){ cb.checked=false; });
  if(v==='all'){
    document.querySelectorAll('.archive-toggle').forEach(function(cb){ cb.checked=true; });
  }else{
    document.querySelectorAll('.archive-toggle').forEach(function(cb){ cb.checked=(cb.value===v); });
  }
}
function syncSelectFromCheckboxes(){
  var sel=document.getElementById('sourceSelect');
  if(!sel) return;
  var boxes=document.querySelectorAll('.archive-toggle:checked');
  var n=boxes.length;
  if(n===0){ sel.value='all'; return; }
  if(n===ARCHIVE_KEYS.length){ sel.value='all'; return; }
  if(n===1){ sel.value=boxes[0].value; return; }
  var quick=document.getElementById('archiveModeQuick');
  var custom=document.getElementById('archiveModeCustom');
  if(quick&&custom&&quick.checked){
    custom.checked=true;
    quick.checked=false;
    var qw=document.getElementById('archiveQuickWrap');
    var cw=document.getElementById('archiveCustomWrap');
    if(qw) qw.hidden=true;
    if(cw) cw.hidden=false;
  }
}
function onArchiveModeChange(){
  var custom=isArchiveCustomMode();
  var qw=document.getElementById('archiveQuickWrap');
  var cw=document.getElementById('archiveCustomWrap');
  if(qw) qw.hidden=custom;
  if(cw) cw.hidden=!custom;
  if(custom) syncCheckboxesFromSelect();
  else syncSelectFromCheckboxes();
  updateArchiveHint();
  updatePreview();
}
function onQuickArchiveChange(){
  syncCheckboxesFromSelect();
  updateArchiveHint();
  updatePreview();
}
function getSourceParam(){
  if(!isArchiveCustomMode()){
    var sel=document.getElementById('sourceSelect');
    var v=sel?String(sel.value||'all').trim():'all';
    return v||'all';
  }
  var boxes=document.querySelectorAll('.archive-toggle:checked');
  if(boxes.length===0) return '';
  if(boxes.length===ARCHIVE_KEYS.length) return 'all';
  var keys=[];
  for(var i=0;i<boxes.length;i++) keys.push(boxes[i].value);
  return keys.sort().join(',');
}
function selectAllArchives(){
  document.querySelectorAll('.archive-toggle').forEach(function(cb){ cb.checked=true; });
  onArchiveChange();
}
function clearArchives(){
  document.querySelectorAll('.archive-toggle').forEach(function(cb){ cb.checked=false; });
  onArchiveChange();
}
function onArchiveChange(){
  updateArchiveHint();
  updatePreview();
}
function updateArchiveHint(){
  var el=document.getElementById('archivePickHint');
  if(!el) return;
  if(!isArchiveCustomMode()){
    var sel=document.getElementById('sourceSelect');
    if(!sel){ el.textContent=''; return; }
    if(sel.value==='all') el.textContent='All archives';
    else el.textContent=sel.options[sel.selectedIndex].text;
    return;
  }
  var n=document.querySelectorAll('.archive-toggle:checked').length;
  if(n===0) el.textContent='No archives selected \\u2014 choose at least one';
  else if(n===ARCHIVE_KEYS.length) el.textContent='All archives';
  else el.textContent=n+' archive'+(n===1?'':'s')+' selected';
}
function searchLoadingStatus(){
  if(!isArchiveCustomMode()){
    var sel=document.getElementById('sourceSelect');
    var v=sel?String(sel.value||'all').trim():'all';
    if(!v||v==='all') return 'Searching archives\\u2026';
    var L=sel&&sel.options[sel.selectedIndex]?sel.options[sel.selectedIndex].text:'';
    return 'Searching '+L+' only\\u2026';
  }
  var p=getSourceParam();
  if(p==='all'||p==='') return p==='' ? 'Searching\\u2026' : 'Searching archives\\u2026';
  var parts=p.split(',');
  if(parts.length===1){
    var Lb=ARCHIVE_LABELS[parts[0]];
    return 'Searching '+(Lb||parts[0])+' only\\u2026';
  }
  return 'Searching '+parts.length+' archives\\u2026';
}
function setLog(msg){document.getElementById('logLine').textContent=msg;}
function getActive(){var r=[];document.querySelectorAll('.themes-panel input[type=checkbox]:checked').forEach(function(b){r.push(b.value);});return r;}
function updatePreview(){
  var n=getActive().length;
  var el=document.getElementById('selCount');
  el.textContent=n?n+' selected':'';
  if(!n)document.getElementById('statusTxt').textContent='No themes selected';
}
function selectAllThemes(){document.querySelectorAll('.themes-panel input[type=checkbox]').forEach(function(b){b.checked=true;});updatePreview();}
function selectNoneThemes(){document.querySelectorAll('.themes-panel input[type=checkbox]').forEach(function(b){b.checked=false;});updatePreview();}
function secAll(btn){btn.closest('.theme-section-body').querySelectorAll('input[type=checkbox]').forEach(function(b){b.checked=true;});updatePreview();}
function secNone(btn){btn.closest('.theme-section-body').querySelectorAll('input[type=checkbox]').forEach(function(b){b.checked=false;});updatePreview();}
function resetAllFilters(){
  document.querySelectorAll('.themes-panel input[type=checkbox]').forEach(function(b){b.checked=false;});
  // re-check defaults
  ['alchemy','astrology','hermetic','manuscripts','symbolism','romantic','visionary','engraving'].forEach(function(k){
    var cb=document.querySelector('.themes-panel input[value="'+k+'"]');if(cb)cb.checked=true;
  });
  var mq=document.getElementById('archiveModeQuick');
  if(mq) mq.checked=true;
  var s=document.getElementById('sourceSelect');if(s)s.value='all';
  var qw=document.getElementById('archiveQuickWrap');var cw=document.getElementById('archiveCustomWrap');
  if(qw) qw.hidden=false; if(cw) cw.hidden=true;
  document.querySelectorAll('.archive-toggle').forEach(function(cb){ cb.checked=true; });
  updateArchiveHint();
  document.getElementById('resultsSection').innerHTML='';
  setStatus('Filters reset. Select themes and search.');
  updatePreview();
}

// ── doSearch / Discover infinite scroll ───────────────────────────────────────
var currentResults=[];
var lastSearchRequestedCount=24;
/** Per /api/search/stream run — matches server/doSearch cap; larger = longer single stream + more live partials. */
var DISCOVER_BATCH_COUNT=96;
/** First Search: smaller target for faster first screen; load-more / auto-pump use DISCOVER_BATCH_COUNT. */
var DISCOVER_FIRST_BATCH_COUNT=24;
/** First auto-pump after initial screen (then DISCOVER_BATCH_COUNT on scroll / later pumps). */
var DISCOVER_SECOND_BATCH_COUNT=48;
var DISCOVER_MAX_TOTAL_CARDS=888;
/** Pause before chained load-more after a stream ends (0 when first batch already painted tiles). */
var DISCOVER_AUTO_PUMP_MS=400;
var discoverAutoPumpGen=0;
var discoverLoadMoreInFlight=false;
var discoverExhausted=false;
var discoverAggSources={};
var discoverSessionMs=0;
var discoverSessionT0=null;
var discoverSearchSeq=0;
/** Incremented on user cancel and on each new /api/search/stream run so stale SSE handlers cannot repaint the status bar. */
var discoverActiveStreamEpoch=0;
var discoverScrollIo=null;
/* Registered by runDiscoverStream so cancelDiscoverSearch can reach internal teardown logic
   (ticker interval, termTickerLines) even though they live in the function's closure. */
var _discoverCancelHook=null;
/** Matches the inner myReleaseToken for whichever stream currently owns _discoverCancelHook. */
var _discoverReleaseToken=null;
var _discoverSearching=false;
/** Term ticker lives at module scope so cancel/stop always clears the rotate interval (hook may be null between auto-pump batches). */
var termTickerLines=[];
var termTickerIdx=0;
var termTickerTimer=null;
var TERM_TICKER_ROTATE_MS=320;
var TERM_TICKER_MAX=60;
function stopTermTickerRotate(){
  if(termTickerTimer){ clearInterval(termTickerTimer); termTickerTimer=null; }
}
function discoverClearTermTicker(){
  stopTermTickerRotate();
  termTickerLines=[];
  termTickerIdx=0;
  var el=document.getElementById('searchTermTicker');
  if(el){ el.textContent=''; el.removeAttribute('title'); }
}
function applyTermTickerVisible(){
  if(!_discoverSearching){ discoverClearTermTicker(); return; }
  var el=document.getElementById('searchTermTicker');if(!el)return;
  if(!termTickerLines.length){ el.textContent=''; el.removeAttribute('title'); return; }
  var i=((termTickerIdx%termTickerLines.length)+termTickerLines.length)%termTickerLines.length;
  var x=termTickerLines[i];
  el.textContent=x.display;
  el.title=x.title;
}
function startTermTickerRotate(){
  stopTermTickerRotate();
  if(!_discoverSearching||termTickerLines.length<=1) return;
  termTickerTimer=setInterval(function(){
    if(!_discoverSearching){ discoverClearTermTicker(); return; }
    termTickerIdx=(termTickerIdx+1)%termTickerLines.length;
    applyTermTickerVisible();
  },TERM_TICKER_ROTATE_MS);
}
var _discoverSkeletonTimer=null;
function discoverEnsureSkeletonHeartbeat(on){
  if(_discoverSkeletonTimer){clearInterval(_discoverSkeletonTimer);_discoverSkeletonTimer=null;}
  if(!on) return;
  _discoverSkeletonTimer=setInterval(function(){
    if(_discoverSearchDone) return;
    var grid=document.getElementById('grid');
    if(!grid) return;
    if(!grid.querySelector('.card-skeleton')) grid.appendChild(_makeSkeleton());
  }, 450);
}
function setDiscoverSearchBtnState(searching){
  _discoverSearching=!!searching;
  if(!_discoverSearching) discoverClearTermTicker();
  var btn=document.getElementById('searchBtn');
  if(!btn) return;
  if(_discoverSearching){
    btn.textContent='Stop search';
    btn.classList.add('discover-stop-state');
    discoverEnsureSkeletonHeartbeat(true);
  }else{
    btn.textContent='Search the Archive';
    btn.classList.remove('discover-stop-state');
    discoverEnsureSkeletonHeartbeat(false);
  }
}
function toggleDiscoverSearch(){
  if(_discoverSearching) return cancelDiscoverSearch();
  return doSearch();
}
function cancelDiscoverSearch(){
  try{
    if(window.__discoverAbortCtl) window.__discoverAbortCtl.abort();
  }catch(e){}
  discoverActiveStreamEpoch++;
  // Kill any pending auto-pump load-more timers created by the last stream done handler.
  discoverAutoPumpGen++;
  // Also stop scroll-triggered chaining while cancelled.
  if(discoverScrollIo){try{discoverScrollIo.disconnect();}catch(e){}discoverScrollIo=null;}
  // Hard reset: never leave the app thinking a load-more is still in flight.
  discoverLoadMoreInFlight=false;
  /* Run the hook first — stops the ticker interval and clears its lines so it
     can never fire again after this point, even 320 ms later. */
  if(_discoverCancelHook){try{_discoverCancelHook();}catch(e){}}
  _discoverCancelHook=null;
  _discoverReleaseToken=null;
  discoverClearTermTicker();
  /* Stop the drip queue — kills the card-insertion timer and discards any cards
     that were already buffered but not yet inserted into the DOM. */
  _discoverDripClear();
  clearDiscoverSkeletons();
  setDiscoverSearchBtnState(false);
  var btn=document.getElementById('searchBtn');if(btn) btn.disabled=false;
  var m=document.getElementById('searchMeta');if(m) m.textContent='';
  var c=document.getElementById('searchSourceCounts');if(c) c.textContent='';
  setLog('');
  setStatus('Search cancelled.');
  discoverSessionT0=null;
}
var RECENT_IMG_FP_KEY='iconothicaRecentImgFp';
/** Keep exclude= segment small enough for proxies + browsers (431 = request line / headers too large). */
var RECENT_IMG_FP_MAX=500;
var RECENT_EXCLUDE_MAX_CHARS=10000;
function clientCleanUrl(url){
  if(!url)return'';
  var s=String(url).trim();
  var lower=s.toLowerCase();
  var marker='/proxy?url=';
  var at=lower.indexOf(marker);
  if(at>=0){
    var enc=s.slice(at+marker.length);
    var amp=enc.indexOf('&');
    if(amp>=0) enc=enc.slice(0,amp);
    try{return decodeURIComponent(enc);}catch(e){}
  }
  return s;
}
function imageUrlFingerprintClient(raw){
  if(!raw)return'';
  var u=clientCleanUrl(raw).trim().toLowerCase();
  if(u.indexOf('thumbnail-by-url.json')!==-1){
    if(u.length<=600)return u;
    return u.slice(0,120)+'::'+u.length+'::'+u.slice(-80);
  }
  var q=u.indexOf('?');
  if(q>=0)u=u.slice(0,q);
  if(u.length<=100)return u;
  return u.slice(0,100)+'::'+u.length+'::'+u.slice(-48);
}
function loadRecentImageFingerprints(){
  try{
    var s=sessionStorage.getItem(RECENT_IMG_FP_KEY);
    if(!s)return[];
    var a=JSON.parse(s);
    return Array.isArray(a)?a:[];
  }catch(e){return[];}
}
function saveRecentImageFingerprints(arr){
  try{sessionStorage.setItem(RECENT_IMG_FP_KEY,JSON.stringify(arr));}catch(e){}
}
function fingerprintFromResultRow(w){
  return imageUrlFingerprintClient((w&&w.downloadUrl)||(w&&w.thumbnailUrl)||'');
}
function pushResultsToRecentFingerprints(results){
  if(!results||!results.length)return;
  var list=loadRecentImageFingerprints();
  for(var i=0;i<results.length;i++){
    var fp=fingerprintFromResultRow(results[i]);
    if(!fp)continue;
    var ix=list.indexOf(fp);
    if(ix>=0)list.splice(ix,1);
    list.push(fp);
  }
  while(list.length>RECENT_IMG_FP_MAX)list.shift();
  saveRecentImageFingerprints(list);
}
function buildExcludeQuerySegment(){
  var list=loadRecentImageFingerprints();
  if(!list.length)return'';
  var enc=list.map(function(f){return encodeURIComponent(f);}).join(',');
  while(enc.length>RECENT_EXCLUDE_MAX_CHARS&&list.length>12){
    list.shift();
    saveRecentImageFingerprints(list);
    enc=list.map(function(f){return encodeURIComponent(f);}).join(',');
  }
  return enc.length?'&exclude='+enc:'';
}
function normalizeProgressChipLabel(k){
  if(k==null||k==='')return k;
  var s=String(k).trim();
  var low=s.toLowerCase();
  if(low==='wikimedia'||low==='wikimedia commons')return 'Wikimedia Commons';
  if(/^wikimedia\\s*cat/i.test(s))return 'Wikimedia Commons';
  if(low==='wikimediacategory')return 'Wikimedia Commons';
  if(low.indexOf('wikimedia')===0&&low.indexOf('commons')!==-1)return 'Wikimedia Commons';
  return s;
}
function mergeBatchSourcesIntoAgg(dst,batchSrcs,batchRows){
  var srcs=batchSrcs||{};
  if(!srcs||Object.keys(srcs).length===0){
    srcs={};
    if(batchRows&&batchRows.length){
      batchRows.forEach(function(w){
        if(!w)return;
        var s=w.source;if(s==null||s==='')s='Unknown';
        srcs[s]=(srcs[s]||0)+1;
      });
    }
  }
  Object.keys(srcs).forEach(function(k){
    var nk=normalizeProgressChipLabel(k);
    dst[nk]=(dst[nk]||0)+srcs[k];
  });
}
function ensureDiscoverGridShell(){
  var sec=document.getElementById('resultsSection');
  if(document.getElementById('grid'))return;
  sec.innerHTML='<div class="results-toolbar"><div class="results-header">Retrieved Artefacts</div><button class="tool-btn" onclick="exportResultsCSV()">Export CSV</button></div><div class="grid" id="grid"></div><div id="discoverScrollSentinel" class="discover-scroll-sentinel" style="height:1px;margin-top:8px" aria-hidden="true"></div><p id="discoverLoadFoot" class="discover-load-foot" style="font-size:11px;opacity:.85;margin:8px 0 0"></p>';
}
// ── Wikimedia CDN image throttle (client-side) ────────────────────────────────
// upload.wikimedia.org will 429 if we burst-request thumbnails. Keep a very small
// in-browser queue so Wikimedia images reliably "pull through" without blank tiles.
var _wmQ=[];
var _wmInFlight=0;
var _wmMax=1;           // max concurrent Wikimedia <img> loads
var _wmNextAt=0;        // next earliest start time (ms)
var _wmBlankGif='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

function wmProxyUrlFor(real){
  try{
    if(!real) return '';
    var u=new URL(real, location.href);
    var p=u.pathname||'';
    var file=null;
    // thumb: /wikipedia/commons/thumb/<h1>/<h2>/<filename>/<N>px-<filename>
    var m=p.match(/\\/wikipedia\\/commons\\/thumb\\/[^/]+\\/[^/]+\\/([^/]+)\\/\\d+px-[^/]+$/i);
    if(m && m[1]) file=m[1];
    // original: /wikipedia/commons/<h1>/<h2>/<filename>
    if(!file){
      var m2=p.match(/\\/wikipedia\\/commons\\/[^/]+\\/[^/]+\\/([^/]+)$/i);
      if(m2 && m2[1]) file=m2[1];
    }
    if(!file) return '';
    file=decodeURIComponent(file);
    var special='https://commons.wikimedia.org/wiki/Special:FilePath/'+encodeURIComponent(file)+'?width=640';
    return '/proxy?url='+encodeURIComponent(special);
  }catch(e){
    return '';
  }
}

function wmEnqueue(img){
  try{
    if(!img || !img.getAttribute) return;
    if(!img.getAttribute('data-wm-src')) return;
    if(img.getAttribute('data-wm-queued')==='1') return;
    img.setAttribute('data-wm-queued','1');
    _wmQ.push(img);
    wmPump();
  }catch(e){}
}
function wmPump(){
  if(_wmInFlight>=_wmMax) return;
  var now=Date.now();
  var wait=_wmNextAt-now;
  if(wait>0){
    setTimeout(wmPump, Math.min(wait+5, 800));
    return;
  }
  while(_wmQ.length){
    var img=_wmQ.shift();
    if(!img || !img.getAttribute) continue;
    if(!img.isConnected) continue;
    var real=img.getAttribute('data-wm-src');
    if(!real) continue;
    _wmInFlight++;
    _wmNextAt=Date.now()+280; // spacing between starts (ms)
    // Keep retry cache-busters stable per attempt.
    var tries=0;
    try{tries=parseInt(img.getAttribute('data-wm-tries')||'0',10)||0;}catch(e){tries=0;}
    try{
      if(tries>0){
        // Only cache-bust on retries (first attempt should be CDN-cacheable and fast).
        var u=new URL(real, location.href);
        u.searchParams.set('_wm', String(Date.now()));
        img.src=u.toString();
      }else{
        img.src=real;
      }
    }catch(e2){
      img.src=(tries>0)
        ?(real+(real.indexOf('?')>=0?'&':'?')+'_wm='+Date.now())
        :real;
    }
    return;
  }
}
function wmDone(img){
  try{
    if(img){
      img.removeAttribute('data-wm-src');
      img.removeAttribute('data-wm-queued');
      img.removeAttribute('data-wm-src2');
      img.removeAttribute('data-wm-fb');
    }
  }catch(e){}
  _wmInFlight=Math.max(0,_wmInFlight-1);
  wmPump();
}
function wmFail(img, idx){
  try{
    if(img){
      var tries=0;
      try{tries=parseInt(img.getAttribute('data-wm-tries')||'0',10)||0;}catch(e){tries=0;}

      // If direct CDN fails, fall back once to our proxy (Special:FilePath) which tends to
      // succeed even when upload.wikimedia.org is rate-limiting.
      var fb=img.getAttribute('data-wm-fb')||'0';
      var alt=img.getAttribute('data-wm-src2')||'';
      // IMPORTANT: fallback immediately on the first error; otherwise the grid can sit blank
      // for 10–20s while we backoff-retry the CDN.
      if(fb!=='1' && alt){
        img.setAttribute('data-wm-fb','1');
        img.setAttribute('data-wm-src', alt);
        img.setAttribute('data-wm-queued','0');
        _wmInFlight=Math.max(0,_wmInFlight-1);
        setTimeout(function(){ wmEnqueue(img); }, 250);
        return;
      }

      if(tries<5){
        img.setAttribute('data-wm-tries', String(tries+1));
        img.setAttribute('data-wm-queued','0');
        // Exponential-ish backoff to wait out 429.
        var delays=[1200, 2600, 5200, 9000, 14000];
        var d=delays[tries]||14000;
        _wmInFlight=Math.max(0,_wmInFlight-1);
        setTimeout(function(){ wmEnqueue(img); }, d);
        return;
      }
    }
  }catch(e){}
  _wmInFlight=Math.max(0,_wmInFlight-1);
  try{
    if(img && img.parentNode){
      img.parentNode.innerHTML='<div class=cimg-ph cimg--tap onclick="openLightbox('+idx+')">&#9775;</div>';
    }
  }catch(e2){}
  wmPump();
}
function wmScan(){
  try{
    var grid=document.getElementById('grid');
    if(!grid) return;
    var imgs=grid.querySelectorAll('img[data-wm-src]');
    for(var i=0;i<imgs.length;i++) wmEnqueue(imgs[i]);
  }catch(e){}
}
var _discoverDripQueue=[];
var _discoverDripTimer=null;
var _discoverSearchDone=false;
var DISCOVER_DRIP_MS=50;
/** First N streamed cards paint immediately (no drip stagger) for faster first screen. */
var DISCOVER_IMMEDIATE_FIRST=8;
function _makeSkeleton(){
  var d=document.createElement('div');
  d.className='card-skeleton';
  d.setAttribute('role','presentation');
  d.setAttribute('aria-hidden','true');
  d.innerHTML='<div class="csk-img"></div><div class="csk-body"><div class="csk-line w40"></div><div class="csk-line w70"></div><div class="csk-line w55"></div><div class="csk-line w30"></div></div>';
  return d;
}
function _discoverDripNext(){
  if(!_discoverDripQueue.length){
    _discoverDripTimer=null;
    /* Queue drained — only clear the skeleton if the search is fully finished.
       While the SSE stream is still active more batches may arrive, so leave
       the skeleton in place as a "still loading" indicator. */
    if(_discoverSearchDone) clearDiscoverSkeletons();
    return;
  }
  var card=_discoverDripQueue.shift();
  var grid=document.getElementById('grid');
  if(grid&&card){
    /* Remove any extra skeletons that accumulated from rapid SSE batches, keep one slot. */
    var skels=grid.querySelectorAll('.card-skeleton');
    var firstSkel=skels[0]||null;
    for(var s=1;s<skels.length;s++) skels[s].remove();
    if(firstSkel){try{grid.replaceChild(card,firstSkel);}catch(e){grid.appendChild(card);}}
    else{grid.appendChild(card);}
    wmScan();
    /* Always maintain one skeleton ahead of the last real card while search is in progress. */
    if(!_discoverSearchDone) grid.appendChild(_makeSkeleton());
  }
  _discoverDripTimer=setTimeout(_discoverDripNext,DISCOVER_DRIP_MS);
}
function _discoverDripClear(){
  if(_discoverDripTimer){clearTimeout(_discoverDripTimer);_discoverDripTimer=null;}
  _discoverDripQueue=[];
  _discoverSearchDone=false;
}
function _discoverMarkSearchDone(){
  _discoverSearchDone=true;
  if(!_discoverDripTimer) clearDiscoverSkeletons();
}
function appendDiscoverCards(works,startIdx,immediate){
  if(!works||!works.length)return;
  var grid=document.getElementById('grid');
  for(var i=0;i<works.length;i++){
    var paintNow=immediate||(startIdx+i<DISCOVER_IMMEDIATE_FIRST);
    var card=createResultCardElement(works[i],startIdx+i,paintNow?i:0);
    if(paintNow){
      if(!grid)continue;
      var skel=grid.querySelector('.card-skeleton');
      if(skel){try{grid.replaceChild(card,skel);}catch(e){grid.appendChild(card);}}
      else{grid.appendChild(card);}
    }else{
      _discoverDripQueue.push(card);
      if(!_discoverDripTimer)_discoverDripTimer=setTimeout(_discoverDripNext,0);
    }
  }
}
function discoverEnsureSingleSkeleton(){
  var grid=document.getElementById('grid');
  if(!grid) return;
  var skels=grid.querySelectorAll('.card-skeleton');
  // trim to zero so we can add exactly one fresh one
  for(var s=0;s<skels.length;s++) skels[s].remove();
  grid.appendChild(_makeSkeleton());
}
function clearDiscoverSkeletons(){
  var grid=document.getElementById('grid');
  if(!grid)return;
  var skels=grid.querySelectorAll('.card-skeleton');
  for(var s=0;s<skels.length;s++) skels[s].remove();
}
function resetDiscoverView(){
  try{ cancelDiscoverSearch(); }catch(e){}
  try{ _discoverDripClear(); }catch(e){}
  try{ currentResults=[]; }catch(e){}
  try{ discoverAggSources={}; }catch(e){}
  try{ discoverExhausted=false; }catch(e){}
  try{ discoverLoadMoreInFlight=false; }catch(e){}
  try{ lastSearchRequestedCount=0; }catch(e){}
  try{
    var sec=document.getElementById('resultsSection');
    if(sec) sec.innerHTML='';
  }catch(e){}
  try{ setLog(''); }catch(e){}
  try{ setStatus(''); }catch(e){}
  try{
    discoverClearTermTicker();
    var m=document.getElementById('searchMeta');if(m) m.textContent='';
    var c=document.getElementById('searchSourceCounts');if(c) c.textContent='';
  }catch(e){}
}
function updateDiscoverFooter(){
  var el=document.getElementById('discoverLoadFoot');
  if(!el)return;
  if(currentResults.length>=DISCOVER_MAX_TOTAL_CARDS){
    el.textContent='Showing maximum '+DISCOVER_MAX_TOTAL_CARDS+' images. Start a new search to load a fresh grid.';
  }else if(discoverExhausted){
    el.textContent='End of results for this search (no more images matched).';
  }else{
    el.textContent='';
  }
}
function ensureDiscoverScrollObserver(){
  var sent=document.getElementById('discoverScrollSentinel');
  if(!sent||discoverExhausted||currentResults.length>=DISCOVER_MAX_TOTAL_CARDS)return;
  if(discoverScrollIo){
    try{discoverScrollIo.disconnect();}catch(e){}
    discoverScrollIo=null;
  }
  discoverScrollIo=new IntersectionObserver(function(entries){
    var hit=false;
    for(var i=0;i<entries.length;i++){
      if(entries[i].isIntersecting){hit=true;break;}
    }
    if(!hit)return;
    discoverTryLoadMore();
  },{root:null,rootMargin:'280px',threshold:0});
  discoverScrollIo.observe(sent);
}
function discoverTryLoadMore(){
  if(discoverLoadMoreInFlight)return;
  if(discoverExhausted)return;
  if(!currentResults||currentResults.length===0)return;
  if(currentResults.length>=DISCOVER_MAX_TOTAL_CARDS)return;
  var keys=getActive();
  if(!keys.length)return;
  var src=getSourceParam();
  if(!src)return;
  runDiscoverStream(true);
}
function doSearch(){ runDiscoverStream(false); }
function runDiscoverStream(isLoadMore){
  var btn=document.getElementById('searchBtn');
  var myReleaseToken={};
  function releaseDiscoverChrome(){
    btn.disabled=false;
    discoverLoadMoreInFlight=false;
    if(_discoverReleaseToken===myReleaseToken){
      _discoverCancelHook=null;
      _discoverReleaseToken=null;
    }
  }
  if(discoverLoadMoreInFlight&&!isLoadMore){
    try{
      if(window.__discoverAbortCtl) window.__discoverAbortCtl.abort();
    }catch(e){}
  }
  if(isLoadMore){
    if(discoverExhausted)return;
    if(!currentResults||currentResults.length===0)return;
    if(currentResults.length>=DISCOVER_MAX_TOTAL_CARDS)return;
  }
  discoverLoadMoreInFlight=true;
  // Keep the main Search/Stop button clickable so the user can cancel immediately.
  btn.disabled=false;
  if(!isLoadMore){
    setDiscoverSearchBtnState(true);
    discoverAutoPumpGen++;
    if(discoverScrollIo){try{discoverScrollIo.disconnect();}catch(e){}discoverScrollIo=null;}
    document.getElementById('resultsSection').innerHTML='';
    currentResults=[];
    discoverAggSources={};
    discoverSessionMs=0;
    discoverSessionT0=Date.now();
    discoverExhausted=false;
    // Always show the "next result" skeleton immediately (prevents blank screen before first SSE delta).
    ensureDiscoverGridShell();
    discoverEnsureSingleSkeleton();
  }
  var keys=getActive();
  if(!keys.length){setStatus('Select at least one theme.');releaseDiscoverChrome();return;}
  var source=getSourceParam();
  if(!source){setStatus('Select at least one archive.');releaseDiscoverChrome();return;}
  var count=isLoadMore
    ? Math.min(
        currentResults.length<=DISCOVER_FIRST_BATCH_COUNT?DISCOVER_SECOND_BATCH_COUNT:DISCOVER_BATCH_COUNT,
        DISCOVER_MAX_TOTAL_CARDS-currentResults.length
      )
    : Math.min(DISCOVER_FIRST_BATCH_COUNT,DISCOVER_MAX_TOTAL_CARDS);
  if(isLoadMore){
    if(count<1){
      discoverExhausted=true;
      updateDiscoverFooter();
      releaseDiscoverChrome();
      return;
    }
  }
  lastSearchRequestedCount=count;
  var myStreamEpoch=++discoverActiveStreamEpoch;
  function discoverStreamStale(){
    return myStreamEpoch!==discoverActiveStreamEpoch;
  }
  setStatus(searchLoadingStatus(),true);
  discoverSearchSeq++;
  var url='/api/search/stream?themes='+encodeURIComponent(keys.join(','))+'&count='+count+'&source='+encodeURIComponent(source)+'&seq='+discoverSearchSeq;
  url+=buildExcludeQuerySegment();
  if(isLoadMore)url+='&continuation=1';
  if(false) url+='&trace=1';
  var logParts={};var searchFeedLines=[];var FEED_MAX=48;var finished=false;
  var debugFeedLines=[];
  var streamPreList=isLoadMore?currentResults.slice():[];
  var streamGridBase=isLoadMore?streamPreList.length:0;
  var streamPartialDomCount=0;
  var streamPartialSeen=false;
  var streamPartialAccum=[];
  var streamRowDedup={};
  var discoverAutoPumpScheduled=false;
  function scheduleEarlyAutoPumpIfNeeded(){
    if(isLoadMore||discoverAutoPumpScheduled||discoverExhausted)return;
    if(!streamPartialSeen||streamPartialDomCount<3)return;
    discoverAutoPumpScheduled=true;
  }
  function discoverRowDedupKey(w,slot){
    if(!w) return 'null::'+String(slot);
    var fp=fingerprintFromResultRow(w);
    if(fp) return 'fp:'+fp;
    return 'm:'+String(w.source||'')+'|'+(w.title!=null?String(w.title).slice(0,120):'')+'|'+String(slot);
  }
  function ingestDiscoverStreamDelta(delta,totalSoFarOpt){
    if(discoverStreamStale()) return;
    if(!delta||!delta.length)return;
    var fresh=[];
    var ii;
    var k;
    for(ii=0;ii<delta.length;ii++){
      k=discoverRowDedupKey(delta[ii],streamPartialDomCount+ii);
      if(streamRowDedup[k]) continue;
      streamRowDedup[k]=1;
      fresh.push(delta[ii]);
    }
    if(!fresh.length)return;
    streamPhase='live';
    streamPartialSeen=true;
    ensureDiscoverGridShell();
    appendDiscoverCards(fresh,streamGridBase+streamPartialDomCount);
    discoverEnsureSingleSkeleton();
    streamPartialDomCount+=fresh.length;
    for(ii=0;ii<fresh.length;ii++) streamPartialAccum.push(fresh[ii]);
    if(!isLoadMore) currentResults=streamPartialAccum.slice();
    else currentResults=streamPreList.concat(streamPartialAccum);
    setStatus(searchLoadingStatus(),true);
    pushResultsToRecentFingerprints(fresh);
    ensureDiscoverScrollObserver();
    updateDiscoverFooter();
    updateSearchMeta();
    scheduleEarlyAutoPumpIfNeeded();
  }
  function pushDebugFeed(line){
    if(!false)return;
    debugFeedLines.push(line);
    if(debugFeedLines.length>80)debugFeedLines=debugFeedLines.slice(-80);
    var el=document.getElementById('searchDebugLive');
    if(el){ el.textContent=debugFeedLines.join('\\n'); el.scrollTop=el.scrollHeight; }
  }
  function clearDebugFeed(){
    debugFeedLines=[];
    var el=document.getElementById('searchDebugLive');
    if(el) el.textContent='';
  }
  var streamPhase='init';
  var metricsT0=Date.now();var poolMax=0;var lastElapsedMs=null;
  var abortCtl=null;
  var lastSearchDoneMeta=null;
  function pushTermTickerLine(d){
    if(finished || !_discoverSearching || discoverStreamStale()) return;
    var src=d.source?String(d.source):'';
    var theme=(d.theme&&String(d.theme))||(d.themeKey&&String(d.themeKey))||'';
    var term=(d.term!=null&&d.term!=='')?String(d.term):'';
    var full=[src,theme,term].filter(function(x){return x;}).join(' \\xb7 ');
    if(!full)return;
    var display=truncateTermProgress(full,140);
    termTickerLines.push({ display: display, title: full });
    if(termTickerLines.length>TERM_TICKER_MAX) termTickerLines=termTickerLines.slice(-TERM_TICKER_MAX);
    termTickerIdx=termTickerLines.length-1;
    applyTermTickerVisible();
    startTermTickerRotate();
  }
  /* Allow cancelDiscoverSearch() — which lives outside this closure — to stop the ticker
     interval and drain its lines immediately on user-initiated stop. Cleared on search end. */
  _discoverReleaseToken=myReleaseToken;
  _discoverCancelHook=function(){
    finished=true;
    discoverClearTermTicker();
  };
  if(!isLoadMore){
    clearSearchUi();
    _discoverDripClear();
    var _oldGrid=document.getElementById('grid');
    if(_oldGrid) _oldGrid.innerHTML='';
    ensureDiscoverGridShell();
    discoverEnsureSingleSkeleton();
    /* Mosaic keeps its grid in view; Discover's skeleton lived below the fold — looked like a blank page until first thumbnails. */
    var _discRs=document.getElementById('resultsSection');
    if(_discRs && typeof _discRs.scrollIntoView === 'function'){
      try{ _discRs.scrollIntoView({ block: 'start', inline: 'nearest' }); }catch(e){}
    }
  }
  function clearSearchUi(){
    clearDiscoverSkeletons();
    discoverClearTermTicker();
    var m=document.getElementById('searchMeta');if(m) m.textContent='';
    var c=document.getElementById('searchSourceCounts');if(c) c.textContent='';
  }
  function updateSearchMeta(){
    if(!_discoverSearching) return;
    var el=document.getElementById('searchMeta');if(!el)return;
    if(streamPhase!=='live'){
      el.textContent=streamPhase==='reading'?'Reading stream\\u2026':'Connecting\\u2026';
      return;
    }
    var sec;
    if(discoverSessionT0!=null){
      sec=((Date.now()-discoverSessionT0)/1000).toFixed(1);
    }else if(lastElapsedMs!=null){
      sec=(lastElapsedMs/1000).toFixed(1);
    }else{
      sec=((Date.now()-metricsT0)/1000).toFixed(1);
    }
    var nRes=(currentResults&&currentResults.length)||0;
    var poolDisplay=Math.max(nRes, streamGridBase+poolMax);
    el.textContent=sec+'s \\xb7 pool '+poolDisplay+(streamPartialSeen?' \\xb7 streaming images':(poolDisplay>0?' \\xb7 filling grid from pool':' \\xb7 assembling grid'));
  }
  function renderSourceCounts(){
    if(!_discoverSearching) return;
    var el=document.getElementById('searchSourceCounts');if(!el)return;
    var keys=Object.keys(logParts).sort().filter(function(s){ return Number(logParts[s]) > 0; });
    if(!keys.length){ el.textContent=''; return; }
    el.textContent=keys.map(function(s){return s+' \\xb7 '+logParts[s];}).join('\\u2003');
  }
  function finish(){
    if(finished)return;
    finished=true;
    if(abortCtl)try{abortCtl.abort();}catch(e){}
  }
  function truncateTermProgress(t,max){
    if(!t)return'';
    t=String(t);
    if(t.length<=max)return t;
    return t.slice(0,Math.max(0,max-1))+'\\u2026';
  }
  function renderSearchLog(){
    setLog(searchFeedLines.join('\\n'));
    var le=document.getElementById('logLine');
    if(le) le.scrollTop=le.scrollHeight;
  }
  function pushSearchFeed(line){
    searchFeedLines.push(line);
    if(searchFeedLines.length>FEED_MAX)searchFeedLines=searchFeedLines.slice(-FEED_MAX);
    renderSearchLog();
  }
  // Older streams omitted kind on SSE JSON; fetch ignores event: lines, so payloads must self-describe.
  function normalizeSsePayload(d){
    if(!d||typeof d!=='object')return d;
    if(d.kind==='doneMeta')return d;
    if(d.kind==='partial')return d;
    if(d.kind)return d;
    if(Array.isArray(d.results))return Object.assign({kind:'done'},d);
    if(d.elapsedMs!=null&&d.note!=null&&d.phase==null&&d.source==null)return Object.assign({kind:'tick'},d);
    if(d.source!=null&&(typeof d.added==='number'||typeof d.total==='number'))
      return Object.assign({kind:'progress',phase:'query',stage:'done'},d);
    if(d.phase==='connect'||d.phase==='query')return Object.assign({kind:'progress'},d);
    return d;
  }
  function handleSseObj(d){
    if(discoverStreamStale()) return;
    if(!_discoverSearching) return;
    if(d.kind==='tick'){
      lastElapsedMs=d.elapsedMs!=null?d.elapsedMs:lastElapsedMs;
      if(streamPhase!=='live'){ streamPhase='live'; metricsT0=metricsT0||Date.now(); }
      updateSearchMeta();
      return;
    }
    if(d.kind==='progress'){
      if(d.elapsedMs!=null) lastElapsedMs=d.elapsedMs;
      if(d.phase==='connect'){
        streamPhase='live';
        metricsT0=Date.now();
        poolMax=0;
        lastSearchDoneMeta=null;
        if(!isLoadMore){
          lastElapsedMs=0;
          logParts={};
          searchFeedLines=[];
          stopTermTickerRotate();
          termTickerLines=[];
          termTickerIdx=0;
          clearDebugFeed();
        }else{
          logParts={};
          Object.keys(discoverAggSources).forEach(function(k){
            logParts[k]=discoverAggSources[k];
          });
          if(false) clearDebugFeed();
        }
        if(_discoverSearching){
          var st=document.getElementById('searchTermTicker');
          if(st){
            if(!isLoadMore||(d.message&&String(d.message).trim())){
              st.textContent=d.message||'';
              st.title=d.message||'';
            }
          }
        }
        renderSourceCounts();
        updateSearchMeta();
        return;
      }
      if(d.phase==='query'&&d.stage==='start'){
        streamPhase='live';
        pushTermTickerLine(d);
        if(false){
          pushDebugFeed('start '+[d.source,(d.theme&&String(d.theme))||(d.themeKey&&String(d.themeKey))||'',truncateTermProgress(d.term||'',72)].filter(Boolean).join(' · '));
        }
        updateSearchMeta();
        return;
      }
      if(d.phase==='query'&&d.stage==='done'){
        streamPhase='live';
        poolMax=Math.max(poolMax,d.total||0);
        if(false&&d.source){
          pushDebugFeed('done '+d.source+' added='+(d.added||0)+' total='+(d.total||0));
        }
        if((d.total||0)>0) ensureDiscoverGridShell();
        if(d.streamPeek&&d.streamPeek.length){
          ingestDiscoverStreamDelta(d.streamPeek,d.total);
        }
        if(d.source==null||d.source===''){ updateSearchMeta(); return; }
        if(d.sourceCounts && typeof d.sourceCounts==='object'){
          // Server sends a full snapshot of rows in the pool per source — do not += each tick (that inflated chips vs pool N).
          if(isLoadMore){
            logParts={};
            Object.keys(discoverAggSources).forEach(function(k){ logParts[k]=discoverAggSources[k]; });
            Object.keys(d.sourceCounts).sort().forEach(function(k){
              var nk=normalizeProgressChipLabel(k);
              logParts[nk]=(discoverAggSources[nk]||0)+(d.sourceCounts[k]||0);
            });
          }else{
            logParts={};
            Object.keys(d.sourceCounts).sort().forEach(function(k){
              var nk=normalizeProgressChipLabel(k);
              logParts[nk]=d.sourceCounts[k];
            });
          }
        }else{
          var nk=normalizeProgressChipLabel(d.source);
          logParts[nk]=(logParts[nk]||0)+(d.added||0);
        }
        renderSourceCounts();
        if(!(d.streamPeek&&d.streamPeek.length)) updateSearchMeta();
        return;
      }
    }
    if(d.kind==='partial'){
      var pr=d.results;
      if(!Array.isArray(pr)) pr=pr?[pr]:[];
      ingestDiscoverStreamDelta(pr,d.totalSoFar);
      return;
    }
    if(d.kind==='doneMeta'){
      lastSearchDoneMeta=d;
      return;
    }
    if(d.kind==='done'){
      finish();
      if(!isLoadMore) clearSearchUi();
      try{
        var merged=Object.assign({},lastSearchDoneMeta||{},d);
        lastSearchDoneMeta=null;
        renderSearchDiagnostics(merged);
        var results=merged.results||[];
        var requested=(typeof merged.requestedCount==='number'&&!isNaN(merged.requestedCount))?merged.requestedCount:lastSearchRequestedCount;
        mergeBatchSourcesIntoAgg(discoverAggSources, merged.sources, results);
        if(merged.elapsedMs!=null) discoverSessionMs+=merged.elapsedMs;
        var nSourcesAgg=Object.keys(discoverAggSources).filter(function(s){return discoverAggSources[s]>0;}).length;
        var tCount=merged.themeCount!=null?merged.themeCount:getActive().length;
        var nArchQ=merged.archivesQueried!=null?merged.archivesQueried:null;
        var scopeNote=(tCount?'\\u2003·\\u2003'+tCount+' theme'+(tCount!==1?'s':'')+'':'')+(nArchQ!=null?'\\u2003·\\u2003'+nArchQ+' archive'+(nArchQ!==1?'s':'')+' queried':'');
        var secStr=discoverSessionMs!=null?('\\u2003·\\u2003'+Math.round(discoverSessionMs/1000)+'s'):'';
        function appendScopeLog(fg){
          if(tCount||nArchQ!=null||merged.sourceParam!=null){
            var sc='Search scope \\u2014 ';
            if(tCount) sc+=tCount+' theme'+(tCount!==1?'s':'');
            if(nArchQ!=null) sc+=(tCount?'; ':'')+nArchQ+' backend'+(nArchQ!==1?'s':'')+' contacted (only collections above appear in the grid)';
            if(merged.sourceParam!=null&&merged.sourceParam!=='') sc+=(tCount||nArchQ!=null?'; ':'')+'source='+merged.sourceParam;
            fg=(fg?fg+'\\n':'')+sc+'.';
          }
          return fg;
        }
        if(!isLoadMore){
          if(!results.length&&streamPartialAccum&&streamPartialAccum.length){
            results=streamPartialAccum.slice();
          }
          if(!results.length){
            _discoverMarkSearchDone();
            var _timedOut=merged&&merged.complete===false;
            setStatus(_timedOut
              ? 'Search timed out before results arrived \\u2014 try again or fewer archives.'
              : 'No results \\u2014 try different themes or archive.');
            setLog('');
            currentResults=[];
            document.getElementById('resultsSection').innerHTML='';
            discoverExhausted=true;
            updateDiscoverFooter();
          }else{
            currentResults=results;
            var partial=results.length<requested||merged.complete===false;
            var totalInGrid=currentResults.length;
            var statusLine;
            if(partial){
              if(results.length>=requested&&merged.complete===false){
                statusLine=totalInGrid+' image'+(totalInGrid!==1?'s':'')+' \\u2014 archive mix below target \\u2014 '+nSourcesAgg+' collection'+(nSourcesAgg!==1?'s':'')+scopeNote+secStr;
              }else{
                statusLine=totalInGrid+' of '+requested+' images \\u2014 '+nSourcesAgg+' collection'+(nSourcesAgg!==1?'s':'')+scopeNote+secStr;
              }
            }else{
              statusLine=totalInGrid+' image'+(totalInGrid!==1?'s':'')+' \\u2014 '+nSourcesAgg+' collection'+(nSourcesAgg!==1?'s':'')+' in this grid'+scopeNote+secStr;
            }
            setStatus(statusLine);
            var finalParts=Object.keys(discoverAggSources).sort().map(function(s){return s+' \\xb7 '+discoverAggSources[s];});
            var fg=finalParts.length?(partial?'Grid \\u2014 ':'Final grid \\u2014 ')+finalParts.join('\\u2003'):'';
            setLog(appendScopeLog(fg));
            if(streamPartialDomCount>0){
              /* Streaming already built the grid — avoid wipe+re-render flash.
                 Append any final results that weren't in the stream (deduped). */
              var _seenFps=Object.create(null);
              for(var _si=0;_si<streamPartialAccum.length;_si++){
                var _sfp=fingerprintFromResultRow(streamPartialAccum[_si]);
                if(_sfp)_seenFps[_sfp]=true;
              }
              var _extra=[];
              for(var _ri=0;_ri<results.length;_ri++){
                var _rfp=fingerprintFromResultRow(results[_ri]);
                if(!_rfp||!_seenFps[_rfp])_extra.push(results[_ri]);
              }
              if(_extra.length)appendDiscoverCards(_extra,streamPartialAccum.length);
              var _merged=streamPartialAccum.slice();
              for(var _ei=0;_ei<_extra.length;_ei++)_merged.push(_extra[_ei]);
              currentResults=_merged;
              updateDiscoverFooter();
              ensureDiscoverScrollObserver();
              _discoverMarkSearchDone();
            }else{
              _discoverMarkSearchDone();
              renderCards(results);
            }
            pushResultsToRecentFingerprints(currentResults);
          }
        }else{
          if(!results.length){
            discoverExhausted=true;
          }else{
            var grid=document.getElementById('grid');
            if(streamPartialDomCount>0&&grid){
              while(grid.children.length>streamGridBase) grid.removeChild(grid.lastChild);
            }
            currentResults=streamPreList.concat(results);
            ensureDiscoverGridShell();
            appendDiscoverCards(results,streamGridBase,true);
            _discoverMarkSearchDone();
            pushResultsToRecentFingerprints(results);
            if(currentResults.length>=DISCOVER_MAX_TOTAL_CARDS) discoverExhausted=true;
          }
          var partialBatch=results.length&&(results.length<requested||merged.complete===false);
          var totalInGrid=currentResults.length;
          var statusLine;
          if(!totalInGrid){
            statusLine='No more images matched for this search.';
          }else if(partialBatch&&results.length){
            statusLine=totalInGrid+' image'+(totalInGrid!==1?'s':'')+' \\u2014 loaded '+results.length+' this batch \\u2014 '+nSourcesAgg+' collection'+(nSourcesAgg!==1?'s':'')+scopeNote+secStr;
          }else{
            statusLine=totalInGrid+' image'+(totalInGrid!==1?'s':'')+' \\u2014 '+nSourcesAgg+' collection'+(nSourcesAgg!==1?'s':'')+' in this grid'+scopeNote+secStr;
          }
          setStatus(statusLine);
          var finalParts2=Object.keys(discoverAggSources).sort().map(function(s){return s+' \\xb7 '+discoverAggSources[s];});
          var fg2=finalParts2.length?('Final grid \\u2014 ')+finalParts2.join('\\u2003'):'';
          setLog(appendScopeLog(fg2));
        }
      }catch(err){setStatus('Error loading results.');}
      releaseDiscoverChrome();
      // If we will auto-load more, keep the button in Stop state; otherwise revert.
      var willAutoPump = !discoverExhausted && currentResults && currentResults.length>0 && currentResults.length<DISCOVER_MAX_TOTAL_CARDS;
      setDiscoverSearchBtnState(willAutoPump);
      ensureDiscoverScrollObserver();
      updateDiscoverFooter();
      var _apGen=discoverAutoPumpGen;
      if(!discoverExhausted&&currentResults&&currentResults.length>0&&currentResults.length<DISCOVER_MAX_TOTAL_CARDS){
        var _pumpDelay=discoverAutoPumpScheduled?0:DISCOVER_AUTO_PUMP_MS;
        if(!discoverAutoPumpScheduled) discoverAutoPumpScheduled=true;
        setTimeout(function(){
          if(_apGen!==discoverAutoPumpGen)return;
          if(discoverLoadMoreInFlight)return;
          if(discoverExhausted)return;
          if(!currentResults||currentResults.length>=DISCOVER_MAX_TOTAL_CARDS)return;
          if(!getActive().length)return;
          if(!getSourceParam())return;
          discoverTryLoadMore();
        },_pumpDelay);
      }
      return;
    }
    if(d.kind==='error'){
      finish();
      if(!isLoadMore) clearSearchUi();
      setStatus('Search failed: '+(d.message||'Unknown error'));
      setLog('');
      releaseDiscoverChrome();
      setDiscoverSearchBtnState(false);
    }
  }
  renderSearchLog();
  updateSearchMeta();
  abortCtl=new AbortController();
  window.__discoverAbortCtl=abortCtl;
  var nl=String.fromCharCode(10);
  fetch(url,{signal:abortCtl.signal,credentials:'same-origin',headers:{'Accept':'text/event-stream'}}).then(function(resp){
    if(!resp.ok){
      finished=true;
      if(!isLoadMore) clearSearchUi();
      setStatus('Search failed (HTTP '+resp.status+')');
      setLog('');
      btn.disabled=false;
      discoverLoadMoreInFlight=false;
      return;
    }
    var body=resp.body;
    if(!body||typeof body.getReader!=='function'){
      finished=true;
      if(!isLoadMore) clearSearchUi();
      setStatus('Streaming not supported in this browser');
      releaseDiscoverChrome();
      return;
    }
    streamPhase='live';
    metricsT0=Date.now();
    if(!isLoadMore) searchFeedLines=[];
    updateSearchMeta();
    var reader=body.getReader();
    var dec=new TextDecoder();
    var sseLineBuf='';
    var sseAcc=[];
    function flushSseEvent(lines){
      var parts=[];
      for(var i=0;i<lines.length;i++){
        var L=lines[i].trim();
        if(L.charCodeAt(0)===0xfeff) L=L.slice(1);
        var low=L.toLowerCase();
        if(low.length>=5&&low.slice(0,5)==='data:') parts.push(L.slice(5).trim());
      }
      if(!parts.length)return;
      var json=parts.join(nl);
      try{ handleSseObj(normalizeSsePayload(JSON.parse(json))); }catch(e){
        if(typeof console!=='undefined'&&console.error) console.error('SSE JSON parse error',e,json);
      }
    }
    function pump(){
      reader.read().then(function(r){
        if(finished||discoverStreamStale())return;
        if(r.done){
          if(sseAcc.length) flushSseEvent(sseAcc);
          if(!finished){
            finish();
            if(!isLoadMore) clearSearchUi();
            setStatus('Stream ended before results');
            releaseDiscoverChrome();
          }
          return;
        }
        sseLineBuf+=dec.decode(r.value,{stream:true});
        if(sseLineBuf.length&&sseLineBuf.charCodeAt(0)===0xfeff) sseLineBuf=sseLineBuf.slice(1);
        sseLineBuf=sseLineBuf.split('\\r').join('');
        for(;;){
          var p=sseLineBuf.indexOf(nl);
          if(p<0)break;
          var line=sseLineBuf.slice(0,p);
          sseLineBuf=sseLineBuf.slice(p+nl.length);
          if(line===''){
            flushSseEvent(sseAcc);
            sseAcc=[];
          }else{
            sseAcc.push(line);
          }
        }
        if(!finished&&!discoverStreamStale()) return pump();
      }).catch(function(err){
        if(err.name==='AbortError'){
          if(!isLoadMore) clearSearchUi();
          setLog('');
          releaseDiscoverChrome();
          setDiscoverSearchBtnState(false);
          return;
        }
        if(!finished){
          finish();
          if(!isLoadMore) clearSearchUi();
          setStatus('Stream error: '+err.message);
          setLog('');
          releaseDiscoverChrome();
          setDiscoverSearchBtnState(false);
        }
      });
    }
    return pump();
  }).catch(function(err){
    if(err.name==='AbortError'){
      if(!isLoadMore) clearSearchUi();
      setLog('');
      releaseDiscoverChrome();
      setDiscoverSearchBtnState(false);
      return;
    }
    if(!finished){
      if(!isLoadMore) clearSearchUi();
      setStatus('Cannot reach server. Is it running?');
      setLog('');
      releaseDiscoverChrome();
      setDiscoverSearchBtnState(false);
    }
  });
}

// ── renderCards (final results only — grid appears once when search completes) ─
function imgErr(el, idx){
  if(!el) return;
  var src = el.currentSrc || el.src || '';
  // Wikimedia is frequently 429-rate-limited; retry a few times with backoff before giving up.
  if(src && src.indexOf('upload.wikimedia.org') !== -1){
    var tries = 0;
    try { tries = parseInt(el.getAttribute('data-wm-retry') || '0', 10) || 0; } catch(e) { tries = 0; }
    if(tries < 4){
      el.setAttribute('data-wm-retry', String(tries + 1));
      var delays = [1200, 2600, 5200, 9000];
      var wait = delays[tries] || 9000;
      setTimeout(function(){
        try{
          var u = new URL(src, location.href);
          u.searchParams.set('_retry', String(Date.now()));
          el.src = u.toString();
        }catch(e2){
          el.src = src + (src.indexOf('?')>=0?'&':'?') + '_retry=' + Date.now();
        }
      }, wait);
      return;
    }
  }
  try{
    el.parentNode.innerHTML='<div class=cimg-ph cimg--tap onclick="openLightbox('+idx+')">&#9775;</div>';
  }catch(e3){}
}
function createResultCardElement(w,i,animIdx){
  var card=document.createElement('div');card.className='card';card.style.animationDelay=(Math.min(animIdx!=null?animIdx:i,8)*0.05)+'s';
  var thumb=w.thumbnailUrl||w.downloadUrl||'';var saved=isInCollection(w);
  var srcLower=String(w.source||'').toLowerCase();
  // For Wikimedia, MFA Boston, Polona, and Gallica, force the card to use the same URL
  // as the detailed view (downloadUrl) so grid and lightbox cannot diverge.
  if(srcLower.indexOf('wikimedia commons')!==-1||
     srcLower.indexOf('museum of fine arts, boston')!==-1||
     srcLower.indexOf('polona (national library of poland)')!==-1||
     srcLower.indexOf('gallica (bnf)')!==-1){
    if(w.downloadUrl) thumb=w.downloadUrl;
  }
  // Treat Wikimedia-backed sources as Wikimedia even when URLs are proxied.
  var isWm = srcLower.indexOf('wikimedia commons')!==-1||
             srcLower.indexOf('museum of fine arts, boston')!==-1||
             srcLower.indexOf('polona (national library of poland)')!==-1||
             srcLower.indexOf('gallica (bnf)')!==-1;
  var wmAlt = isWm ? wmProxyUrlFor(thumb) : '';
  var imgHtml=(thumb&&(/^https?:\\/\\//.test(thumb)||/^\\//.test(thumb)))
    ?(isWm
      ?'<div class="cimg"><img src="'+_wmBlankGif+'" data-wm-src="'+esc(thumb)+'"'+(wmAlt?' data-wm-src2="'+esc(wmAlt)+'"':'')+' decoding="async"'+(i<12?' fetchpriority="high"':'')+imgReferrerPolicyAttr(w,thumb)+' onload="wmDone(this)" onerror="wmFail(this,'+i+')" onclick="openLightbox('+i+')"></div>'
      :'<div class="cimg"><img src="'+esc(thumb)+'" decoding="async"'+(i<12?' fetchpriority="high"':'')+imgReferrerPolicyAttr(w,thumb)+' onerror="imgErr(this,'+i+')" onclick="openLightbox('+i+')"></div>')
    :'<div class="cimg cimg--tap" onclick="openLightbox('+i+')"><div class="cimg-ph">&#9775;</div></div>';
  var thLbl=w._themeLabel?' <span class="ctheme">\\u2014 '+esc(w._themeLabel)+'</span>':'';
  var dlBtn=w.downloadUrl?'<a class="bdl" href="'+esc(w.downloadUrl)+'" target="_blank" rel="noopener">Download</a>':'';
  var srcBtn=w.sourceUrl?'<a class="bsrc" href="'+esc(w.sourceUrl)+'" target="_blank" rel="noopener">Archive</a>':'';
  var saveBtn='<button class="bsave'+(saved?' saved':'')+'" onclick="toggleSave('+i+',this)">'+(saved?'\\u2665':'\\u2661')+'</button>';
  card.innerHTML=imgHtml+'<div class="cbody"><div class="cbody-detail" tabindex="0" role="button" aria-label="Open full details and description" onclick="openLightbox('+i+')" onkeydown="if(event.key===\\'Enter\\'||event.key===\\' \\'){event.preventDefault();openLightbox('+i+');}"><div class="csource">'+esc(w.source||'')+thLbl+'</div><div class="ctitle">'+esc(w.title||'Untitled')+'</div><div class="cmeta">'+esc(w.artist||'')+(w.date?' \\xb7 '+esc(w.date):'')+'</div><div class="cdesc">'+(w.description?cardDescriptionPreview(w.description):'')+'</div></div><div class="cbtns">'+dlBtn+srcBtn+saveBtn+'</div></div>';
  return card;
}
function renderCards(works){
  currentResults=works;
  ensureDiscoverGridShell();
  var grid=document.getElementById('grid');
  _discoverDripClear();
  if(grid) grid.innerHTML='';
  appendDiscoverCards(works,0,true);
  wmScan();
  updateDiscoverFooter();
  ensureDiscoverScrollObserver();
}

// ── Lightbox ──────────────────────────────────────────────────────────────────
var lbWork=null;
function openLightboxFromWork(w){
  if(!w)return;
  lbWork=w;
  setLightboxMedia(w);
  var vm=document.getElementById('viewMosaic');
  var omitThemeInLb=vm&&!vm.hidden;
  document.getElementById('lbSrc').textContent=(w.source||'')+(w._themeLabel&&!omitThemeInLb?' \\u2014 '+w._themeLabel:'');
  document.getElementById('lbTitle').textContent=w.title||'Untitled';
  document.getElementById('lbArtist').textContent=(w.artist||'')+(w.date?' \\xb7 '+w.date:'');
  document.getElementById('lbDesc').textContent=descriptionForLightbox(w.description||'');
  var dlA=document.getElementById('lbDl');dlA.href=w.downloadUrl||'#';dlA.style.display=w.downloadUrl?'':'none';
  var arA=document.getElementById('lbArchive');arA.href=w.sourceUrl||'#';arA.style.display=w.sourceUrl?'':'none';
  updateLbSaveBtn();
  document.getElementById('lightbox').classList.add('open');document.body.style.overflow='hidden';
}
function openLightbox(idx){
  var w=currentResults[idx];
  if(!w)return;
  openLightboxFromWork(w);
}

// ── Mosaic (random API — continuous grid) ───────────────────────────────────
var mosaicWorks=[];
var mosaicRunning=false;
/** Bumped on Clear so stale fetch completion handlers do not reschedule a dead pump (fixes one tile after clear). */
var mosaicPumpGen=0;
var mosaicEntered=false;
var MOSAIC_MAX_CELLS=12000;
var MOSAIC_DEDUP_WINDOW=16000;
var mosaicDedupOrder=[];
var mosaicDedupSeen=Object.create(null);
/** Image URL fingerprints already shown (download + thumb). Source-page keys stay in mosaicDedup* for server exclude only. */
var mosaicPrimarySeen=Object.create(null);
/** Cross-session: rolling fingerprints + last Mosaic stint snapshot (see mosaicFlushLeavingMosaic). */
var MOSAIC_HISTORY_FP_LS='iconotheca_mosaic_seen_img_fp';
var MOSAIC_PREV_VISIT_LS='iconotheca_mosaic_previous_visit_img_fp';
var mosaicHistoryFp=[];
var mosaicPrevVisitBlocklist=[];
var mosaicThisVisitImageFp=[];
var _mosaicHistorySaveTimer=null;
function mosaicLoadHistoryFromStorage(){
  try{
    var raw=localStorage.getItem(MOSAIC_HISTORY_FP_LS);
    var arr=raw?JSON.parse(raw):null;
    mosaicHistoryFp=Array.isArray(arr)?arr:[];
    if(mosaicHistoryFp.length>18000) mosaicHistoryFp=mosaicHistoryFp.slice(-18000);
  }catch(e){ mosaicHistoryFp=[]; }
}
function mosaicLoadPrevVisitFromStorage(){
  try{
    var raw=localStorage.getItem(MOSAIC_PREV_VISIT_LS);
    var arr=raw?JSON.parse(raw):null;
    mosaicPrevVisitBlocklist=Array.isArray(arr)?arr.slice():[];
  }catch(e){ mosaicPrevVisitBlocklist=[]; }
}
function mosaicSeedSeenFromHistory(){
  var i;
  for(i=0;i<mosaicHistoryFp.length;i++){
    if(mosaicHistoryFp[i]) mosaicPrimarySeen[mosaicHistoryFp[i]]=true;
  }
}
function mosaicSeedSeenFromPrevVisit(){
  var i;
  for(i=0;i<mosaicPrevVisitBlocklist.length;i++){
    if(mosaicPrevVisitBlocklist[i]) mosaicPrimarySeen[mosaicPrevVisitBlocklist[i]]=true;
  }
}
function mosaicScheduleHistorySave(){
  if(_mosaicHistorySaveTimer) clearTimeout(_mosaicHistorySaveTimer);
  _mosaicHistorySaveTimer=setTimeout(function(){
    _mosaicHistorySaveTimer=null;
    try{
      localStorage.setItem(MOSAIC_HISTORY_FP_LS,JSON.stringify(mosaicHistoryFp));
    }catch(e){}
  },350);
}
function mosaicNoteVisitFingerprint(fp){
  if(!fp)return;
  if(mosaicThisVisitImageFp.indexOf(fp)>=0)return;
  mosaicThisVisitImageFp.push(fp);
}
function mosaicFlushLeavingMosaic(){
  try{
    localStorage.setItem(MOSAIC_PREV_VISIT_LS,JSON.stringify(mosaicThisVisitImageFp.slice()));
  }catch(e){}
  mosaicLoadPrevVisitFromStorage();
}
function mosaicRecordShownFingerprints(w){
  if(!w)return;
  var a=mosaicImageUrlFp(w.downloadUrl||'');
  var b=mosaicImageUrlFp(w.thumbnailUrl||'');
  mosaicNoteVisitFingerprint(a);
  if(b&&b!==a) mosaicNoteVisitFingerprint(b);
  function pushFp(fp){
    if(!fp)return;
    var ix=mosaicHistoryFp.indexOf(fp);
    if(ix>=0) mosaicHistoryFp.splice(ix,1);
    mosaicHistoryFp.push(fp);
    while(mosaicHistoryFp.length>18000) mosaicHistoryFp.shift();
  }
  pushFp(a);
  if(b&&b!==a) pushFp(b);
  var keys=mosaicDedupKeysForWork(w);
  for(var ki=0;ki<keys.length;ki++) pushFp(keys[ki]);
  mosaicScheduleHistorySave();
}
var MOSAIC_PATH='/api/mosaic/next';
var MOSAIC_BATCH_PATH='/api/mosaic/batch';
var MOSAIC_STREAM_PATH='/api/mosaic/stream';
var MOSAIC_BATCH_N=10;
var MOSAIC_PARALLEL_BATCHES=1;
var MOSAIC_THEME_SESSION_KEY='iconothecaMosaicThemeSession';
var _mosaicNeedFresh=true;
var _mosaicPumpClear=false;
function mosaicNewThemeSessionId(){
  try{
    if(typeof crypto!=='undefined'&&crypto.randomUUID) return crypto.randomUUID();
  }catch(e){}
  return 'mts_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,11);
}
function mosaicEnsureThemeSession(reset){
  var id='';
  try{
    if(reset) sessionStorage.removeItem(MOSAIC_THEME_SESSION_KEY);
    id=sessionStorage.getItem(MOSAIC_THEME_SESSION_KEY)||'';
    if(!id||reset){
      id=mosaicNewThemeSessionId();
      sessionStorage.setItem(MOSAIC_THEME_SESSION_KEY,id);
    }
  }catch(e2){
    id=mosaicNewThemeSessionId();
  }
  return id;
}
var _mosaicEsClients=[];
var _mosaicStreamQueues=[];
var _mosaicStreamInterleaveSlot=0;
function mosaicResetStreamQueues(){
  var qi;
  _mosaicStreamQueues=[];
  for(qi=0;qi<MOSAIC_PARALLEL_BATCHES;qi++) _mosaicStreamQueues.push([]);
  _mosaicStreamInterleaveSlot=0;
}
function mosaicFetcherIsHeavyPump(srcKey){
  return srcKey==='fetchChicago'||srcKey==='fetchMet';
}
var MOSAIC_DRAIN_ROUND_MAX=6;
var MOSAIC_DEEP_MIX_THEME_MIN=3;
var _mosaicPumpStreamSources=Object.create(null);
var _mosaicGridSrcCounts=Object.create(null);
var _mosaicGridThemesBySrc=Object.create(null);
var _mosaicPumpPaintedBySrc=Object.create(null);
var _mosaicLastPaintedSrc='';
var _mosaicDrainSrcPainted=Object.create(null);
var _mosaicPumpStartedAt=0;
function mosaicDeepMixCap(){
  var n=MOSAIC_BATCH_N||10;
  return Math.min(3,Math.max(2,Math.ceil(n/4)));
}
function mosaicThemeKeyForWork(w){
  return w&&w._theme?String(w._theme):'';
}
function mosaicEnsureThemeSet(srcKey){
  if(!srcKey) return null;
  if(!_mosaicGridThemesBySrc[srcKey]) _mosaicGridThemesBySrc[srcKey]=Object.create(null);
  return _mosaicGridThemesBySrc[srcKey];
}
function mosaicCollectThemesForSrc(srcKey){
  var set=Object.create(null);
  var k;
  var gridSet=_mosaicGridThemesBySrc[srcKey];
  if(gridSet){
    for(k in gridSet){ if(gridSet.hasOwnProperty(k)) set[k]=true; }
  }
  var qi,sl,qq,w,t;
  for(qi=0;qi<_mosaicStreamQueues.length;qi++){
    qq=_mosaicStreamQueues[qi];
    if(!qq) continue;
    for(sl=0;sl<qq.length;sl++){
      w=qq[sl];
      if(mosaicStreamSourceKey(w)===srcKey){
        t=mosaicThemeKeyForWork(w);
        if(t) set[t]=true;
      }
    }
  }
  return set;
}
function mosaicDistinctThemeCountForSrc(srcKey){
  return Object.keys(mosaicCollectThemesForSrc(srcKey)).length;
}
function mosaicSourceHasDeepMix(srcKey){
  return mosaicDistinctThemeCountForSrc(srcKey)>=MOSAIC_DEEP_MIX_THEME_MIN;
}
function mosaicGridCellCount(){
  var grid=document.getElementById('mosaicGrid');
  if(!grid) return mosaicWorks.length;
  var cells=grid.querySelectorAll('.mosaic-cell');
  return cells?cells.length:mosaicWorks.length;
}
function mosaicLastCellMeta(){
  var grid=document.getElementById('mosaicGrid');
  if(!grid) return null;
  var cells=grid.querySelectorAll('.mosaic-cell:not([data-mosaic-skel="1"])');
  if(!cells||!cells.length) return null;
  var last=cells[cells.length-1];
  return {
    fetcher:last.getAttribute('data-mosaic-fetcher')||'',
    theme:last.getAttribute('data-mosaic-theme')||'',
  };
}
function mosaicAdjacentWouldDup(work){
  var meta=mosaicLastCellMeta();
  if(!meta) return false;
  var srcKey=mosaicStreamSourceKey(work);
  var th=mosaicThemeKeyForWork(work);
  if(meta.fetcher&&srcKey&&meta.fetcher===srcKey){
    if(!meta.theme||!th||meta.theme===th) return true;
  }
  return false;
}
function mosaicMayPaintFromSource(srcKey,isFirstCell){
  if(!srcKey) return true;
  if(isFirstCell) return true;
  if(_mosaicDrainSrcPainted[srcKey]) return false;
  var painted=_mosaicPumpPaintedBySrc[srcKey]||0;
  var deep=mosaicSourceHasDeepMix(srcKey);
  var cap=deep?mosaicDeepMixCap():2;
  var gridSources=Object.keys(_mosaicGridSrcCounts).length;
  if(!deep){
    if(painted>=2) return false;
    if(gridSources<2&&painted>=1) return false;
    if(_mosaicLastPaintedSrc===srcKey&&painted>=1) return false;
  }else if(painted>=cap) return false;
  return true;
}
function mosaicRecordPaintFromSource(w){
  var srcKey=mosaicStreamSourceKey(w);
  if(!srcKey) return;
  _mosaicPumpPaintedBySrc[srcKey]=(_mosaicPumpPaintedBySrc[srcKey]||0)+1;
  _mosaicLastPaintedSrc=srcKey;
  _mosaicDrainSrcPainted[srcKey]=true;
  var th=mosaicThemeKeyForWork(w);
  if(th){
    var ts=mosaicEnsureThemeSet(srcKey);
    ts[th]=true;
  }
}
function mosaicResetPumpStreamSources(){
  _mosaicPumpStreamSources=Object.create(null);
  _mosaicGridSrcCounts=Object.create(null);
  _mosaicGridThemesBySrc=Object.create(null);
  _mosaicPumpPaintedBySrc=Object.create(null);
  _mosaicLastPaintedSrc='';
  _mosaicDrainSrcPainted=Object.create(null);
}
function mosaicStreamSourceKey(w){
  if(!w) return '';
  if(w._slideshowFetcher) return String(w._slideshowFetcher);
  if(w.source) return String(w.source);
  return '';
}
function mosaicNotePumpStreamSource(w){
  var k=mosaicStreamSourceKey(w);
  if(k) _mosaicPumpStreamSources[k]=true;
}
function mosaicPumpStreamSourceCount(){
  return Object.keys(_mosaicPumpStreamSources).length;
}
function mosaicDrainOneInterleavedWork(runGen){
  var i;
  var sl;
  var w;
  var errEl=document.getElementById('mosaicError');
  _mosaicDrainSrcPainted=Object.create(null);
  var isFirstCell=mosaicGridCellCount()===0;
  var srcCount=mosaicPumpStreamSourceCount();
  var elapsed=Date.now()-(_mosaicPumpStartedAt||0);
  var allowOneHeavy=isFirstCell||elapsed>150;
  var deferredHeavy=false;
  function tryPaintWork(work,slotIdx){
    var srcKey=mosaicStreamSourceKey(work);
    if(!isFirstCell){
      if(srcCount<2&&mosaicFetcherIsHeavyPump(srcKey)&&!allowOneHeavy){
        _mosaicStreamQueues[slotIdx].push(work);
        deferredHeavy=true;
        return false;
      }
      if(!mosaicMayPaintFromSource(srcKey,false)){
        _mosaicStreamQueues[slotIdx].push(work);
        return false;
      }
      if(mosaicAdjacentWouldDup(work)){
        _mosaicStreamQueues[slotIdx].push(work);
        return false;
      }
    }
    if(mosaicAppendWork(work)){
      if(srcKey) _mosaicGridSrcCounts[srcKey]=(_mosaicGridSrcCounts[srcKey]||0)+1;
      mosaicRecordPaintFromSource(work);
      mosaicNotePumpStreamSource(work);
      mosaicEnsureSingleSkeleton(runGen);
      if(errEl) errEl.hidden=true;
      isFirstCell=false;
      return true;
    }
    return false;
  }
  for(i=0;i<MOSAIC_PARALLEL_BATCHES;i++){
    sl=(_mosaicStreamInterleaveSlot+i)%MOSAIC_PARALLEL_BATCHES;
    if(!_mosaicStreamQueues[sl]||!_mosaicStreamQueues[sl].length) continue;
    _mosaicStreamInterleaveSlot=(sl+1)%MOSAIC_PARALLEL_BATCHES;
    w=_mosaicStreamQueues[sl].shift();
    if(tryPaintWork(w,sl)) return true;
  }
  if(deferredHeavy){
    for(i=0;i<MOSAIC_PARALLEL_BATCHES;i++){
      sl=(_mosaicStreamInterleaveSlot+i)%MOSAIC_PARALLEL_BATCHES;
      if(!_mosaicStreamQueues[sl]||!_mosaicStreamQueues[sl].length) continue;
      _mosaicStreamInterleaveSlot=(sl+1)%MOSAIC_PARALLEL_BATCHES;
      w=_mosaicStreamQueues[sl].shift();
      var srcKey3=mosaicStreamSourceKey(w);
      if(!isFirstCell&&mosaicFetcherIsHeavyPump(srcKey3)&&mosaicPumpStreamSourceCount()<2) continue;
      if(tryPaintWork(w,sl)) return true;
    }
  }
  return false;
}
function mosaicDrainAllStreamQueues(runGen,maxRounds){
  var n=0;
  var r=0;
  var limit=maxRounds==null?MOSAIC_DRAIN_ROUND_MAX:(maxRounds|0);
  if(limit<1) limit=1;
  while(r<limit){
    if(!mosaicDrainOneInterleavedWork(runGen)) break;
    n++;
    r++;
  }
  return n;
}
function mosaicCloseAllStreams(){
  var i;
  for(i=0;i<_mosaicEsClients.length;i++){
    try{ _mosaicEsClients[i].close(); }catch(e){}
  }
  _mosaicEsClients=[];
  mosaicResetStreamQueues();
}
function mosaicImageUrlFp(raw){
  if(!raw)return'';
  var u=clientCleanUrl(String(raw).trim()).toLowerCase();
  if(u.indexOf('thumbnail-by-url.json')!==-1){
    if(u.length<=600)return u;
    return u.slice(0,120)+'::'+u.length+'::'+u.slice(-80);
  }
  var q=u.indexOf('?'); if(q>=0)u=u.slice(0,q);
  if(u.length<=100)return u;
  return u.slice(0,100)+'::'+u.length+'::'+u.slice(-48);
}
mosaicLoadHistoryFromStorage();
mosaicLoadPrevVisitFromStorage();
mosaicSeedSeenFromHistory();
mosaicSeedSeenFromPrevVisit();
function mosaicSourcePageKey(w){
  try{
    var g=w&&w.sourceUrl&&String(w.sourceUrl).trim();
    if(g&&/^https?:\\/\\//i.test(g)) return 's:'+g.split('?')[0].toLowerCase().slice(0,260);
  }catch(e){}
  return '';
}
function mosaicTitleSeriesKey(w){
  if(!w) return '';
  var t=String(w.title||'').trim();
  if(!t) return '';
  var low=t.toLowerCase();
  var seriesHint=/witness seminar|seminar.*participants|participants'? statements|list of participants|programme|program\\b.*seminar/i.test(low);
  var base=t;
  var colon=t.indexOf(':');
  var comma=t.indexOf(',');
  if(colon>=12) base=t.slice(0,colon);
  else if(comma>=12) base=t.slice(0,comma);
  base=base.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  if(base.length<10) return '';
  if(!seriesHint&&base.length<24) return '';
  return 'series:'+base.slice(0,72);
}
function mosaicDedupKeysForWork(w){
  var keys=[];
  var sk=mosaicSourcePageKey(w);
  if(sk) keys.push(sk);
  var seriesK=mosaicTitleSeriesKey(w);
  if(seriesK) keys.push(seriesK);
  var a=mosaicImageUrlFp(w.downloadUrl||'');
  var b=mosaicImageUrlFp(w.thumbnailUrl||'');
  if(a) keys.push(a);
  if(b&&b!==a) keys.push(b);
  return keys;
}
function mosaicIsDuplicateWork(w){
  var a=mosaicImageUrlFp(w.downloadUrl||'');
  var b=mosaicImageUrlFp(w.thumbnailUrl||'');
  if((a&&mosaicPrimarySeen[a])||(b&&mosaicPrimarySeen[b])) return true;
  var keys=mosaicDedupKeysForWork(w);
  var i,k;
  for(i=0;i<keys.length;i++){
    k=keys[i];
    if(mosaicDedupSeen[k]) return true;
  }
  if(a) mosaicPrimarySeen[a]=true;
  if(b) mosaicPrimarySeen[b]=true;
  for(i=0;i<keys.length;i++){
    k=keys[i];
    if(!mosaicDedupSeen[k]){
      mosaicDedupSeen[k]=true;
      mosaicDedupOrder.push(k);
    }
  }
  while(mosaicDedupOrder.length>MOSAIC_DEDUP_WINDOW){
    var old=mosaicDedupOrder.shift();
    delete mosaicDedupSeen[old];
  }
  return false;
}
function mosaicExcludeQuery(){
  var combined=mosaicDedupOrder.concat(mosaicHistoryFp).concat(mosaicPrevVisitBlocklist);
  var MOSAIC_EXCLUDE_SERVER_CAP=220;
  if(combined.length>MOSAIC_EXCLUDE_SERVER_CAP) combined=combined.slice(-MOSAIC_EXCLUDE_SERVER_CAP);
  if(!combined.length) return '';
  var budget=56000;
  var maxTry=Math.min(1200, combined.length);
  var n;
  var keys;
  var enc;
  for(n=maxTry; n>=1; n--){
    keys=combined.slice(-n);
    enc=keys.map(function(k){ return encodeURIComponent(k); }).join(',');
    if(enc.length<=budget) return '?exclude='+enc;
  }
  var one=combined[combined.length-1];
  return one ? '?exclude='+encodeURIComponent(String(one).slice(0,4000)) : '';
}
function mosaicBatchQuerySuffix(slotForQuery, freshFlag){
  var parts=['n='+String(MOSAIC_BATCH_N)];
  var sl=slotForQuery==null?0:Math.max(0,Math.min(MOSAIC_PARALLEL_BATCHES-1,slotForQuery|0));
  parts.push('slot='+String(sl));
  var ts=mosaicEnsureThemeSession(false);
  if(ts) parts.push('themeSession='+encodeURIComponent(ts));
  if(freshFlag) parts.push('fresh=1');
  if(_mosaicPumpClear){
    parts.push('clear=1');
    _mosaicPumpClear=false;
  }
  var ex=mosaicExcludeQuery();
  if(ex&&ex.length>1) parts.push(ex.slice(1));
  return '?'+parts.join('&');
}
function mosaicBatchUrlsToTry(slotForQuery, freshFlag){
  var suf=mosaicBatchQuerySuffix(slotForQuery, freshFlag);
  var bases=[];
  function add(b){ if(b&&bases.indexOf(b)<0) bases.push(b); }
  try{
    var c=sessionStorage.getItem('iconothecaMosaicOrigin');
    if(c) add(c.replace(/\\/$/,'')+MOSAIC_BATCH_PATH);
  }catch(e){}
  add(MOSAIC_BATCH_PATH);
  if(typeof window!=='undefined'&&window.__ICONOTHECA_API_ORIGIN__){
    var bo=String(window.__ICONOTHECA_API_ORIGIN__).replace(/\\/$/,'');
    if(bo) add(bo+MOSAIC_BATCH_PATH);
  }
  try{
    var meta=document.querySelector('meta[name="iconotheca-api-origin"]');
    if(meta&&meta.content) add(meta.content.replace(/\\/$/,'')+MOSAIC_BATCH_PATH);
  }catch(e){}
  try{
    var ls=localStorage.getItem('iconothecaApiOrigin');
    if(ls) add(ls.replace(/\\/$/,'')+MOSAIC_BATCH_PATH);
  }catch(e){}
  add('http://127.0.0.1:8000'+MOSAIC_BATCH_PATH);
  add('http://localhost:8000'+MOSAIC_BATCH_PATH);
  return bases.map(function(b){ return b+suf; });
}
function mosaicBatchUrlsToTryBusted(slot){
  var useFresh=_mosaicNeedFresh;
  if(slot===MOSAIC_PARALLEL_BATCHES-1) _mosaicNeedFresh=false;
  var u=mosaicBatchUrlsToTry(slot,useFresh);
  var tag='&_mb='+encodeURIComponent(String(slot)+'::'+Date.now()+'::'+Math.random().toString(36).slice(2,9));
  for(var i=0;i<u.length;i++) u[i]+=tag;
  return u;
}
function mosaicStreamUrlsToTry(slot, useFresh){
  var suf=mosaicBatchQuerySuffix(slot, useFresh);
  var bases=[];
  function add(b){ if(b&&bases.indexOf(b)<0) bases.push(b); }
  try{
    var c=sessionStorage.getItem('iconothecaMosaicOrigin');
    if(c) add(c.replace(/\\/$/,'')+MOSAIC_STREAM_PATH);
  }catch(e){}
  add(MOSAIC_STREAM_PATH);
  if(typeof window!=='undefined'&&window.__ICONOTHECA_API_ORIGIN__){
    var bo=String(window.__ICONOTHECA_API_ORIGIN__).replace(/\\/$/,'');
    if(bo) add(bo+MOSAIC_STREAM_PATH);
  }
  try{
    var meta=document.querySelector('meta[name="iconotheca-api-origin"]');
    if(meta&&meta.content) add(meta.content.replace(/\\/$/,'')+MOSAIC_STREAM_PATH);
  }catch(e){}
  try{
    var ls=localStorage.getItem('iconothecaApiOrigin');
    if(ls) add(ls.replace(/\\/$/,'')+MOSAIC_STREAM_PATH);
  }catch(e){}
  add('http://127.0.0.1:8000'+MOSAIC_STREAM_PATH);
  add('http://localhost:8000'+MOSAIC_STREAM_PATH);
  return bases.map(function(b){ return b+suf; });
}
function mosaicUrlsToTry(){
  var ex=mosaicExcludeQuery();
  var bases=[];
  function add(b){ if(b&&bases.indexOf(b)<0) bases.push(b); }
  try{
    var c=sessionStorage.getItem('iconothecaMosaicOrigin');
    if(c) add(c.replace(/\\/$/,'')+MOSAIC_PATH);
  }catch(e){}
  add(MOSAIC_PATH);
  if(typeof window!=='undefined'&&window.__ICONOTHECA_API_ORIGIN__){
    var bo=String(window.__ICONOTHECA_API_ORIGIN__).replace(/\\/$/,'');
    if(bo) add(bo+MOSAIC_PATH);
  }
  try{
    var meta=document.querySelector('meta[name="iconotheca-api-origin"]');
    if(meta&&meta.content) add(meta.content.replace(/\\/$/,'')+MOSAIC_PATH);
  }catch(e){}
  try{
    var ls=localStorage.getItem('iconothecaApiOrigin');
    if(ls) add(ls.replace(/\\/$/,'')+MOSAIC_PATH);
  }catch(e){}
  add('http://127.0.0.1:8000'+MOSAIC_PATH);
  add('http://localhost:8000'+MOSAIC_PATH);
  return bases.map(function(b){ return b+ex; });
}
function mosaicLooksLikeApiJson(data){
  return data&&typeof data==='object'&&(typeof data.ok==='boolean'||data.error!=null);
}
function mosaicRememberOriginFromRequestUrl(requestUrl){
  try{
    var u=new URL(requestUrl,window.location.href);
    if(u.origin!==window.location.origin) sessionStorage.setItem('iconothecaMosaicOrigin',u.origin);
    else sessionStorage.removeItem('iconothecaMosaicOrigin');
  }catch(e){}
}
function mosaicTrimGridToMax(){
  var grid=document.getElementById('mosaicGrid');
  if(!grid) return;
  while(grid.children.length>MOSAIC_MAX_CELLS){
    var fc=grid.firstChild;
    if(!fc) break;
    if(fc.getAttribute&&fc.getAttribute('data-mosaic-skel')==='1'){
      grid.removeChild(fc);
      continue;
    }
    grid.removeChild(fc);
    if(mosaicWorks.length) mosaicWorks.shift();
  }
}
function mosaicEnsureSingleSkeleton(gen){
  var grid=document.getElementById('mosaicGrid');
  if(!grid||!mosaicRunning) return;
  var skels;
  for(;;){
    skels=grid.querySelectorAll('[data-mosaic-skel="1"]');
    if(skels.length<=1) break;
    try{ grid.removeChild(skels[skels.length-1]); }catch(e){}
  }
  if(skels.length===1) return;
  if(MOSAIC_MAX_CELLS-grid.children.length<1) return;
  var gStr=String(gen);
  var d=document.createElement('div');
  d.className='mosaic-cell mosaic-skeleton';
  d.setAttribute('data-mosaic-skel','1');
  d.setAttribute('data-mosaic-skel-gen',gStr);
  d.setAttribute('role','presentation');
  d.setAttribute('aria-hidden','true');
  grid.appendChild(d);
  mosaicTrimGridToMax();
}
function mosaicFetchNextJson(urls,i){
  if(i>=urls.length) return Promise.resolve({ httpOk:false, status:0, data:null, exhausted:true });
  var url=urls[i];
  var ctrl=(typeof AbortController!=='undefined')?new AbortController():null;
  var to=ctrl?setTimeout(function(){ try{ ctrl.abort(); }catch(e){} },12000):null;
  return fetch(url,{ credentials:'omit', mode:'cors', cache:'no-store', signal:ctrl?ctrl.signal:undefined }).then(function(r){
    if(to) clearTimeout(to);
    return r.text().then(function(text){
      var data=null;
      if(text){ try{ data=JSON.parse(text); }catch(e){} }
      if(mosaicLooksLikeApiJson(data)){
        mosaicRememberOriginFromRequestUrl(r.url||url);
        return { httpOk:r.ok, status:r.status, data:data, exhausted:false };
      }
      if(r.status===404||(r.ok&&!mosaicLooksLikeApiJson(data))) return mosaicFetchNextJson(urls,i+1);
      return { httpOk:r.ok, status:r.status, data:data, exhausted:false };
    });
  }).catch(function(){
    if(to) clearTimeout(to);
    return mosaicFetchNextJson(urls,i+1);
  });
}
function showAppView(mode){
  var vd=document.getElementById('viewDiscover');
  var vm=document.getElementById('viewMosaic');
  var nd=document.getElementById('navDiscover');
  var nm=document.getElementById('navMosaic');
  if(!vd||!vm)return false;
  // Switching internal tabs must leave no background activity running.
  try{ resetDiscoverView(); }catch(e){}
  try{
    mosaicRunning=false;
    mosaicPumpGen++;
    mosaicCloseAllStreams();
    var mg=document.getElementById('mosaicGrid'); if(mg) mg.innerHTML='';
    var me=document.getElementById('mosaicError'); if(me){me.hidden=true; me.textContent='';}
  }catch(e){}
  if(mode==='mosaic'){
    vd.hidden=true;vm.hidden=false;
    if(nd)nd.classList.remove('site-nav-active');
    if(nm)nm.classList.add('site-nav-active');
    mosaicLoadPrevVisitFromStorage();
    mosaicSeedSeenFromPrevVisit();
    mosaicThisVisitImageFp=[];
    _mosaicNeedFresh=true;
    mosaicEnsureThemeSession(true);
    if(!mosaicEntered)mosaicEntered=true;
    mosaicRunning=true;
    mosaicUpdatePauseBtn();
    var _burstGen=mosaicPumpGen;
    function burstPump(){
      if(!mosaicRunning)return;
      if(_burstGen!==mosaicPumpGen)return;
      mosaicPump();
    }
    if(typeof requestAnimationFrame==='function'){
      requestAnimationFrame(burstPump);
    }else{
      setTimeout(burstPump,0);
    }
  }else{
    if(!vm.hidden){ mosaicFlushLeavingMosaic(); }
    vm.hidden=true;vd.hidden=false;
    if(nm)nm.classList.remove('site-nav-active');
    if(nd)nd.classList.add('site-nav-active');
    mosaicRunning=false;
  }
  return false;
}
window.addEventListener('pagehide',function(){
  var vm=document.getElementById('viewMosaic');
  if(vm&&!vm.hidden){ mosaicFlushLeavingMosaic(); }
  // Leaving the page (e.g. navigating to Shop): abort any in-flight work.
  try{ if(typeof cancelDiscoverSearch==='function') cancelDiscoverSearch(); }catch(e){}
  try{ mosaicRunning=false; mosaicPumpGen++; mosaicCloseAllStreams(); }catch(e){}
});
// Deep-link support so Shop can link directly to Mosaic.
(function(){
  try{
    var qs=new URLSearchParams(location.search||'');
    var v=qs.get('view');
    if(v==='mosaic') showAppView('mosaic');
  }catch(e){}
})();
// Do not use visibilitychange to cancel Discover or Mosaic: switching *browser* tabs sets
// document.hidden and would abort searches even though the user is still on Iconotheca.
// In-app view switches use showAppView() (resetDiscoverView → cancelDiscoverSearch); full
// navigation away uses pagehide above.
function mosaicUpdatePauseBtn(){
  var b=document.getElementById('mosaicBtnPause');
  if(b)b.textContent=mosaicRunning?'Pause':'Resume';
}
function mosaicPumpShowMessage(res,errEl){
  if(res.exhausted){
    if(errEl){errEl.textContent='No images this try — retrying (Wikimedia Commons / Europeana in the browser, or run node server.js for all archives).';errEl.hidden=false;}
    return 220;
  }
  if(res.httpOk&&res.data&&res.data.ok===false){
    if(errEl){errEl.textContent='No image this round — trying again.';errEl.hidden=false;}
    return 100;
  }
  if(!res.httpOk){
    var msg=res.data&&res.data.error?String(res.data.error):('Request failed ('+res.status+').');
    if(errEl){errEl.textContent=msg;errEl.hidden=false;}
    return 280;
  }
  if(errEl){errEl.textContent='No image this round — trying again.';errEl.hidden=false;}
  return 80;
}
function mosaicPump(){
  if(!mosaicRunning)return;
  var vm=document.getElementById('viewMosaic');
  if(!vm||vm.hidden){mosaicRunning=false;return;}
  var runGen=mosaicPumpGen;
  var nextMs=0;
  var errEl=document.getElementById('mosaicError');
  mosaicEnsureSingleSkeleton(runGen);
  function tryClientAfter(res){
    if(runGen!==mosaicPumpGen) return Promise.resolve();
    var batchFn=typeof mosaicClientBatchWorks==='function'?mosaicClientBatchWorks:null;
    var fn=typeof mosaicClientRandomWork==='function'?mosaicClientRandomWork:null;
    if(batchFn){
      return batchFn(22).then(function(works){
        if(runGen!==mosaicPumpGen) return;
        var added=0,wk;
        if(works&&works.length){
          for(wk=0;wk<works.length;wk++){
            if(mosaicAppendWork(works[wk])) added++;
          }
          mosaicEnsureSingleSkeleton(runGen);
          if(errEl&&added) errEl.hidden=true;
          if(!added) nextMs=0;
          return;
        }
        if(!fn){
          nextMs=mosaicPumpShowMessage(res,errEl);
          return Promise.resolve();
        }
        return fn().then(function(w){
          if(runGen!==mosaicPumpGen) return;
          if(w){
            if(mosaicAppendWork(w)){
              mosaicEnsureSingleSkeleton(runGen);
              if(errEl)errEl.hidden=true;
            }else{
              nextMs=0;
            }
            return;
          }
          nextMs=mosaicPumpShowMessage(res,errEl);
        });
      });
    }
    if(!fn){
      nextMs=mosaicPumpShowMessage(res,errEl);
      return Promise.resolve();
    }
    return fn().then(function(w){
      if(runGen!==mosaicPumpGen) return;
      if(w){
        if(mosaicAppendWork(w)){
          mosaicEnsureSingleSkeleton(runGen);
          if(errEl)errEl.hidden=true;
        }else{
          nextMs=0;
        }
        return;
      }
      nextMs=mosaicPumpShowMessage(res,errEl);
    });
  }
  function scheduleContinuation(){
    if(runGen!==mosaicPumpGen)return;
    if(!mosaicRunning)return;
    setTimeout(function(){
      if(runGen!==mosaicPumpGen)return;
      if(!mosaicRunning)return;
      mosaicPump();
    },nextMs);
  }
  function applyOneBatchJson(res){
    if(runGen!==mosaicPumpGen) return 0;
    var added=0,wj,w,sk;
    if(res.httpOk&&res.data&&res.data.ok&&res.data.works&&Array.isArray(res.data.works)&&res.data.works.length){
      for(wj=0;wj<res.data.works.length;wj++){
        w=res.data.works[wj];
        sk=mosaicStreamSourceKey(w);
        if(!mosaicMayPaintFromSource(sk,mosaicGridCellCount()===0)) continue;
        if(mosaicAppendWork(w)){
          mosaicRecordPaintFromSource(w);
          added++;
        }
      }
      return added;
    }
    if(res.httpOk&&res.data&&res.data.ok&&res.data.work){
      w=res.data.work;
      sk=mosaicStreamSourceKey(w);
      if(!mosaicMayPaintFromSource(sk,mosaicGridCellCount()===0)) return 0;
      if(mosaicAppendWork(w)){
        mosaicRecordPaintFromSource(w);
        return 1;
      }
    }
    return 0;
  }
  function mosaicPumpJsonBatch(){
    var fetchPromises=[];
    for(var pb=0;pb<MOSAIC_PARALLEL_BATCHES;pb++){
      fetchPromises.push(mosaicFetchNextJson(mosaicBatchUrlsToTryBusted(pb),0));
    }
    var addedTotal=0;
    fetchPromises.forEach(function(fp){
      fp.then(function(one){
        if(runGen!==mosaicPumpGen) return;
        var a=applyOneBatchJson(one);
        addedTotal+=a;
        if(a){
          mosaicEnsureSingleSkeleton(runGen);
          if(errEl) errEl.hidden=true;
        }
      });
    });
    Promise.all(fetchPromises)
      .then(function(pair){
        if(runGen!==mosaicPumpGen) return;
        if(addedTotal>0){
          nextMs=0;
          return;
        }
        return tryClientAfter((pair&&pair[0])||{ exhausted:true, httpOk:false, status:0, data:null });
      })
      .catch(function(){
        if(runGen!==mosaicPumpGen) return;
        return tryClientAfter({ exhausted:true, httpOk:false, status:0, data:null });
      })
      .then(scheduleContinuation, scheduleContinuation);
  }
  if(typeof EventSource!=='undefined' && !window.__ICONOTHECA_MOSAIC_STREAM_OFF__){
    var streamFresh=_mosaicNeedFresh;
    _mosaicNeedFresh=false;
    mosaicResetStreamQueues();
    mosaicResetPumpStreamSources();
    var streamDone=0;
    var streamAdded=0;
    var pumpContinuedEarly=false;
    var pumpStartedAt=Date.now();
    _mosaicPumpStartedAt=pumpStartedAt;
    function maybeContinuePumpEarly(){
      if(pumpContinuedEarly||runGen!==mosaicPumpGen) return;
      if(streamAdded<1) return;
      var elapsed=Date.now()-pumpStartedAt;
      if(streamAdded<2&&mosaicPumpStreamSourceCount()<2&&elapsed<250) return;
      pumpContinuedEarly=true;
      streamAdded+=mosaicDrainAllStreamQueues(runGen,3);
      mosaicCloseAllStreams();
      nextMs=0;
      scheduleContinuation();
    }
    function oneStreamFinished(){
      if(pumpContinuedEarly) return;
      streamDone++;
      if(streamDone<MOSAIC_PARALLEL_BATCHES) return;
      streamAdded+=mosaicDrainAllStreamQueues(runGen);
      if(streamAdded>0){
        nextMs=0;
        scheduleContinuation();
        return;
      }
      tryClientAfter({ exhausted:true, httpOk:false, status:0, data:null }).then(scheduleContinuation, scheduleContinuation);
    }
    function openStreamForSlot(sl,delayMs){
      setTimeout(function(){
        if(runGen!==mosaicPumpGen) return;
        var urls=mosaicStreamUrlsToTry(sl, streamFresh);
        var uIdx=0;
        function tryOpenStreamUrl(){
          if(runGen!==mosaicPumpGen){ oneStreamFinished(); return; }
          if(uIdx>=urls.length){ oneStreamFinished(); return; }
          var url=urls[uIdx++];
          var es=new EventSource(url);
          _mosaicEsClients.push(es);
          var gotDone=false;
          es.onmessage=function(ev){
            if(runGen!==mosaicPumpGen) return;
            try{
              var d=JSON.parse(ev.data);
              if(d.kind==='work'&&d.work){
                _mosaicStreamQueues[sl].push(d.work);
                if(mosaicDrainOneInterleavedWork(runGen)){
                  streamAdded++;
                  maybeContinuePumpEarly();
                }
              }
              if(d.kind==='done'){
                if(gotDone) return;
                gotDone=true;
                try{ es.close(); }catch(e4){}
                oneStreamFinished();
              }
            }catch(e5){}
          };
          es.onerror=function(){
            if(gotDone) return;
            try{ es.close(); }catch(e6){}
            if(uIdx<urls.length) tryOpenStreamUrl();
            else oneStreamFinished();
          };
        }
        tryOpenStreamUrl();
      },delayMs||0);
    }
    for(var slOpen=0;slOpen<MOSAIC_PARALLEL_BATCHES;slOpen++){
      openStreamForSlot(slOpen,0);
    }
    return;
  }
  mosaicPumpJsonBatch();
}
function mosaicAppendWork(w){
  var grid=document.getElementById('mosaicGrid');
  if(!grid||!w)return false;
  var u=(w.thumbnailUrl||w.downloadUrl)||'';
  var srcLower=w&&w.source?String(w.source).toLowerCase():'';
  // For Wikimedia, MFA Boston, Polona, and Gallica, use the same URL as detail view
  // (downloadUrl) so Mosaic tiles match the lightbox behaviour exactly.
  if(srcLower.indexOf('wikimedia commons')!==-1||
     srcLower.indexOf('museum of fine arts, boston')!==-1||
     srcLower.indexOf('polona (national library of poland)')!==-1||
     srcLower.indexOf('gallica (bnf)')!==-1){
    if(w.downloadUrl) u=w.downloadUrl;
  }
  if(!u)return false;
  if(mosaicIsDuplicateWork(w)) return false;
  mosaicRecordShownFingerprints(w);
  mosaicWorks.push(w);
  try{
    if(localStorage.getItem('iconothecaMosaicDebug')==='1'){
      console.log('[mosaic] paint theme='+(w._theme||'?')+' term="'+(w._slideshowTerm||'')+'" src='+(w._slideshowFetcher||'?'));
    }
  }catch(eDbg){}
  var cell=document.createElement('button');
  cell.type='button';
  cell.className='mosaic-cell';
  cell.setAttribute('data-mosaic-fetcher', w._slideshowFetcher||'');
  cell.setAttribute('data-mosaic-theme', w._theme||'');
  cell.setAttribute('aria-label',(w.title||'Work')+', '+String(w.source||'').slice(0,80));
  cell.title=(w.title||'Untitled')+' — '+(w.source||'');
  (function(work){
    cell.onclick=function(){openLightboxFromWork(work);};
  })(w);
  var img=document.createElement('img');
  setLbImgReferrerPolicy(img,u);
  img.src=u;
  img.alt='';
  img.decoding='async';
  img.loading='eager';
  var _mosU=String(u||'');
  if(w._mosaicClient&&(_mosU.indexOf('upload.wikimedia.org')>=0||_mosU.indexOf('commons.wikimedia.org/wiki/Special:FilePath')>=0||_mosU.indexOf('api.europeana.eu')>=0)){
    img.referrerPolicy='no-referrer';
  }else{
    img.referrerPolicy='strict-origin-when-cross-origin';
  }
  cell.appendChild(img);
  var skel=grid.querySelector('[data-mosaic-skel="1"]');
  if(skel){
    try{ grid.replaceChild(cell, skel); }catch(e){ grid.appendChild(cell); }
  }else{
    grid.appendChild(cell);
  }
  mosaicTrimGridToMax();
  return true;
}
function mosaicTogglePause(){
  mosaicRunning=!mosaicRunning;
  mosaicUpdatePauseBtn();
  if(mosaicRunning)mosaicPump();
}
function mosaicClear(){
  mosaicPumpGen++;
  mosaicCloseAllStreams();
  _mosaicNeedFresh=true;
  _mosaicPumpClear=true;
  mosaicEnsureThemeSession(false);
  var grid=document.getElementById('mosaicGrid');
  if(grid)grid.innerHTML='';
  mosaicWorks=[];
  mosaicDedupOrder=[];
  mosaicDedupSeen=Object.create(null);
  mosaicPrimarySeen=Object.create(null);
  mosaicLoadPrevVisitFromStorage();
  mosaicSeedSeenFromHistory();
  mosaicSeedSeenFromPrevVisit();
  mosaicThisVisitImageFp=[];
  var err=document.getElementById('mosaicError');
  if(err)err.hidden=true;
  mosaicRunning=true;
  mosaicUpdatePauseBtn();
  if(typeof requestAnimationFrame==='function'){
    requestAnimationFrame(function(){ mosaicPump(); });
  }else{
    setTimeout(function(){ mosaicPump(); },0);
  }
}
function closeLightbox(e){if(e.target===document.getElementById('lightbox'))closeLightboxDirect();}
function closeLightboxDirect(){
  document.getElementById('lightbox').classList.remove('open');
  document.body.style.overflow='';
  var emb=document.getElementById('lbEmbed');
  if(emb){emb.src='';emb.setAttribute('hidden','');}
  var img=document.getElementById('lbImg');
  if(img){img.removeAttribute('src');img.style.display='';}
  var wrap=document.getElementById('lbImgWrap');
  if(wrap)wrap.classList.remove('lb-img--embed');
}
function lbToggleSave(){if(!lbWork)return;if(isInCollection(lbWork))removeFromCollection(lbWork);else addToCollection(lbWork);updateLbSaveBtn();renderCollection();}
function updateLbSaveBtn(){var btn=document.getElementById('lbSaveBtn');var s=lbWork&&isInCollection(lbWork);btn.textContent=s?'\\u2665 Saved to Collection':'\\u2661 Save to Collection';btn.classList.toggle('saved',!!s);}
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'){closeLightboxDirect();return;}
  var lb=document.getElementById('lightbox');
  if(lb&&lb.classList.contains('open'))return;
  var vm=document.getElementById('viewMosaic');
  if(!vm||vm.hidden)return;
  if(e.key===' '||e.code==='Space'){e.preventDefault();mosaicTogglePause();}
});

// ── Collection ────────────────────────────────────────────────────────────────
var collection=[];
try{collection=JSON.parse(localStorage.getItem('iconotheca_coll')||'[]');}catch(e){}
function collKey(w){return(w.downloadUrl||w.title||'').slice(0,80);}
function isInCollection(w){var k=collKey(w);return collection.some(function(c){return collKey(c)===k;});}
function addToCollection(w){if(!isInCollection(w)){collection.push(w);saveCollection();}}
function removeFromCollection(w){var k=collKey(w);collection=collection.filter(function(c){return collKey(c)!==k;});saveCollection();}
function saveCollection(){try{localStorage.setItem('iconotheca_coll',JSON.stringify(collection));}catch(e){}updateCollBadge();}
function updateCollBadge(){document.getElementById('collBadge').textContent=collection.length;}
function toggleSave(idx,btn){
  var w=currentResults[idx];if(!w)return;
  if(isInCollection(w)){removeFromCollection(w);btn.textContent='\\u2661';btn.classList.remove('saved');}
  else{addToCollection(w);btn.textContent='\\u2665';btn.classList.add('saved');}
  renderCollection();if(lbWork&&collKey(lbWork)===collKey(w))updateLbSaveBtn();
}
function toggleCollection(){document.getElementById('collPanel').classList.toggle('open');renderCollection();}
function clearCollection(){if(!confirm('Clear all saved items?'))return;collection=[];saveCollection();renderCollection();}
function renderCollection(){
  var grid=document.getElementById('collGrid');
  if(!collection.length){grid.innerHTML='<div class="coll-empty">No saved images yet.<br><br>Click \\u2661 on any result to save it here.</div>';return;}
  grid.innerHTML=collection.map(function(w,i){
    var thumb=w.thumbnailUrl||w.downloadUrl||'';
    return '<div class="coll-item" onclick="openLbFromColl('+i+')"><img src="'+esc(thumb)+'" alt=""'+imgReferrerPolicyAttr(w,thumb)+' onerror="this.style.background=\\'var(--black3)\\'"><div class="coll-item-title">'+esc((w.title||'Untitled').slice(0,45))+'</div><button class="coll-item-remove" onclick="event.stopPropagation();removeColl('+i+')" title="Remove">\\xd7</button></div>';
  }).join('');
}
function removeColl(idx){collection.splice(idx,1);saveCollection();renderCollection();}
function openLbFromColl(idx){
  lbWork=collection[idx];var w=lbWork;
  setLightboxMedia(w);
  document.getElementById('lbSrc').textContent=w.source||'';
  document.getElementById('lbTitle').textContent=w.title||'Untitled';
  document.getElementById('lbArtist').textContent=(w.artist||'')+(w.date?' \\xb7 '+w.date:'');
  document.getElementById('lbDesc').textContent=descriptionForLightbox(w.description||'');
  document.getElementById('lbDl').href=w.downloadUrl||'#';document.getElementById('lbArchive').href=w.sourceUrl||'#';
  updateLbSaveBtn();document.getElementById('lightbox').classList.add('open');document.body.style.overflow='hidden';
}

// ── Export CSV ────────────────────────────────────────────────────────────────
function exportResultsCSV(){exportCSVData(currentResults,'results');}
function exportCSVCollection(){exportCSVData(collection,'collection');}
function exportCSVData(rows,name){
  if(!rows||!rows.length){alert('No items to export.');return;}
  var lines=['"Title","Artist","Date","Source","Theme","Download URL","Archive URL"'];
  rows.forEach(function(w){lines.push([w.title,w.artist,w.date,w.source,w._themeLabel||'',w.downloadUrl,w.sourceUrl].map(function(v){return '"'+String(v||'').replace(/"/g,'""')+'"';}).join(','));});
  var blob=new Blob([lines.join('\\n')],{type:'text/csv'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='iconotheca-'+name+'.csv';a.click();
}

// ── Bundles (group = section heading in UI) ───────────────────────────────────
var BUNDLE_GROUP_ORDER=['Occult & mysticism','Sacred & ancient','Art & nature','Myth & symbol','Shadow & end'];
var BUNDLES=[
  {group:'Occult & mysticism',name:'Esoteric sampler',themes:['alchemy','astrology','hermetic','gnostic','ceremonial','divination','theosophy']},
  {group:'Occult & mysticism',name:'Rosicrucian path',themes:['rosicrucian','alchemy','hermetic','freemasonry','ceremonial']},
  {group:'Occult & mysticism',name:'Occult revival',themes:['theosophy','freemasonry','rosicrucian','ceremonial','divination','hermetic','visionary']},
  {group:'Occult & mysticism',name:'Dark arts',themes:['witchcraft','grimoires','monsters','vanitas','ceremonial','divination','romantic']},
  {group:'Occult & mysticism',name:'Esoteric rebels',themes:['theosophy','ceremonial','hermetic']},
  {group:'Sacred & ancient',name:'Sacred East',themes:['himalayan','buddhist','hindu','shinto','sufi','jain','mughal']},
  {group:'Sacred & ancient',name:'Medieval sacred',themes:['medieval','manuscripts','byzantine','kabbalah','apocalypse','saints','chivalric']},
  {group:'Sacred & ancient',name:'Ancient mysteries',themes:['ancient_egypt','ancient_greek','mesopotamian','persian','gnostic','funerary']},
  {group:'Sacred & ancient',name:'World traditions',themes:['west_african','mesoamerican','mughal','islamic','celtic','polynesian']},
  {group:'Sacred & ancient',name:'Japanese traditions',themes:['japanese','shinto','mythology']},
  {group:'Art & nature',name:'Visionary art',themes:['romantic','visionary','symbolism','art_nouveau','engraving','mythology','faerie_art']},
  {group:'Art & nature',name:'Print masters',themes:['engraving','symbolism','art_nouveau','romantic']},
  {group:'Art & nature',name:'Natural world',themes:['botanical','zoological','anatomy','maps','bestiaries','prehistoric']},
  {group:'Myth & symbol',name:'Norse & Slavic moods',themes:['mythology','faerie_art','dragon_serpent','allegory','sun_moon_art']},
  {group:'Myth & symbol',name:'World mythologies',themes:['mythology']},
  {group:'Myth & symbol',name:'Hero & monster',themes:['allegory','dragon_serpent','underworld_mythology','monsters','mythology']},
  {group:'Myth & symbol',name:'Signs & symbols',themes:['iconography','heraldry','allegory','vanitas','freemasonry','kabbalah','sacred_geometry']},
  {group:'Myth & symbol',name:'Cosmic vision',themes:['sacred_geometry','sun_moon_art','astrology','hermetic','allegory']},
  {group:'Myth & symbol',name:'The sacred feminine',themes:['great_goddess','faerie_art','allegory','sun_moon_art','witchcraft','ritual']},
  {group:'Myth & symbol',name:'Steppe & nomad',themes:['eurasian_steppe']},
  {group:'Shadow & end',name:'Death & beyond',themes:['funerary','vanitas','grimoires','apocalypse','monsters','ritual','underworld_mythology']},
  {group:'Shadow & end',name:'Sin & judgment',themes:['mythology','vanitas','grimoires','funerary','monsters']},
];
function initBundles(){
  var sel=document.getElementById('bundlesRow');
  if(!sel||sel.tagName!=='SELECT')return;
  var byGroup={};
  BUNDLES.forEach(function(b,i){
    var g=b.group||'Curated';
    if(!byGroup[g])byGroup[g]=[];
    byGroup[g].push({b:b,i:i});
  });
  function addGroup(gn){
    var list=byGroup[gn];
    if(!list||!list.length)return;
    var grp=document.createElement('optgroup');
    grp.label=gn;
    list.forEach(function(item){
      var opt=document.createElement('option');
      opt.value=item.i;
      opt.textContent=item.b.name;
      grp.appendChild(opt);
    });
    sel.appendChild(grp);
  }
  BUNDLE_GROUP_ORDER.forEach(addGroup);
  Object.keys(byGroup).forEach(function(gn){
    if(BUNDLE_GROUP_ORDER.indexOf(gn)<0)addGroup(gn);
  });
}
function onBundleSelect(sel){
  var idx=parseInt(sel.value,10);
  if(isNaN(idx))return;
  var b=BUNDLES[idx];
  if(!b)return;
  document.querySelectorAll('.themes-panel input[type=checkbox]').forEach(function(cb){cb.checked=false;});
  b.themes.forEach(function(t){
    var el=document.querySelector('.themes-panel input[value="'+t+'"]');
    if(el)el.checked=true;
  });
  updatePreview();
}
function doDiscover(){
  var b=BUNDLES[Math.floor(Math.random()*BUNDLES.length)];
  document.querySelectorAll('.themes-panel input[type=checkbox]').forEach(function(cb){cb.checked=false;});
  b.themes.forEach(function(t){var cb=document.querySelector('.themes-panel input[value="'+t+'"]');if(cb)cb.checked=true;});
  updatePreview();doSearch();
}

function scrollToPageTop(){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){window.scrollTo(0,0);}
  else{window.scrollTo({top:0,behavior:'smooth'});}
}
function initScrollTopFab(){
  var btn=document.getElementById('scrollTopBtn');
  if(!btn)return;
  var threshold=280;
  function sync(){
    var y=window.pageYOffset||document.documentElement.scrollTop||0;
    btn.classList.toggle('scroll-top-btn--visible', y>=threshold);
  }
  window.addEventListener('scroll', sync, {passive:true});
  sync();
}

// ── Init ──────────────────────────────────────────────────────────────────────
onArchiveModeChange();initBundles();updateCollBadge();renderCollection();initScrollTopFab();
</script>
</body>
</html>`;
}

// ── Print section summary ─────────────────────────────────────────────────────
console.log('\nSections (UI, non-empty):');
for (const [sec, list] of Object.entries(SECTIONS_UI)) {
  console.log(`  ${sec}: ${list.length} themes`);
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
