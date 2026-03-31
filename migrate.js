/**
 * One-shot migration: extracts JS data + source functions from the monolith HTML
 * and writes them as proper Node.js modules.
 * Run once: node migrate.js   (then delete this file)
 */
'use strict';
const fs = require('fs');
const src = fs.readFileSync('arcane-image-agent.html', 'utf8');
const lines = src.split('\n');

// ── Find line boundaries (0-based) ──────────────────────────────────────────
function firstLine(pattern) {
  const idx = lines.findIndex(l => pattern.test(l));
  if (idx === -1) throw new Error('Pattern not found: ' + pattern);
  return idx;
}

const themeAnchorsStart  = firstLine(/^\/\/ Short, broad "anchor" terms/);
const usedTermsStart     = firstLine(/^var usedTerms = \{\};/);
const wikiCatsStart      = firstLine(/^var WIKIMEDIA_CATEGORIES = \{/);
const fetchWikiStart     = firstLine(/^async function fetchWikimedia\(term/);
const fetchWithTOStart   = firstLine(/^function fetchWithTimeout\(url/);
const apiFetchersStart   = firstLine(/^\/\/ ── API FETCHERS/);
const doSearchStart      = firstLine(/^async function doSearch\(\) \{/);
const renderCardsStart   = firstLine(/^function renderCards\(works\)/);

console.log('Line indices:', {
  themeAnchorsStart, usedTermsStart, wikiCatsStart,
  fetchWikiStart, fetchWithTOStart, doSearchStart, renderCardsStart
});

// ── 1. src/config/themes.js ──────────────────────────────────────────────────
// THEME_ANCHORS + THEMES + MUST_MATCH  (themeAnchorsStart … usedTermsStart)
// WIKIMEDIA_CATEGORIES                 (wikiCatsStart … fetchWikiStart)
const configSection = lines.slice(themeAnchorsStart, usedTermsStart).join('\n').trim();
const wikiSection   = lines.slice(wikiCatsStart, fetchWikiStart).join('\n').trim();

const themesJS = `'use strict';
${configSection}

${wikiSection}

module.exports = { THEME_ANCHORS, THEMES, MUST_MATCH, WIKIMEDIA_CATEGORIES };
`;
fs.writeFileSync('src/config/themes.js', themesJS);
console.log('✓ src/config/themes.js  (' + themesJS.length + ' chars)');

// ── 2. src/sources.js ────────────────────────────────────────────────────────
// All fetch functions: fetchWithTimeoutStart … doSearchStart
// We replace the browser fetchWithTimeout with a Node 22 version,
// and add server-side proxyImageUrl / cleanUrl / cleanWikiMeta / shuffle.
// fetchWithTimeout (standalone) + all source fetch functions
let sourceFnLines = [
  ...lines.slice(fetchWithTOStart, fetchWithTOStart + 13), // just fetchWithTimeout itself
  '', '// ── API FETCHERS ─────────────────────────────────────────', '',
  ...lines.slice(apiFetchersStart + 1, doSearchStart)
];

// Replace the browser fetchWithTimeout (3 lines) with Node 22 version
const ftIdx = sourceFnLines.findIndex(l => l.startsWith('function fetchWithTimeout'));
// Find matching closing brace (first '^}' after ftIdx)
let depth = 0, ftEnd = ftIdx;
for (let i = ftIdx; i < sourceFnLines.length; i++) {
  for (const ch of sourceFnLines[i]) {
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { ftEnd = i; break; } }
  }
  if (depth === 0 && i > ftIdx) break;
}
sourceFnLines.splice(ftIdx, ftEnd - ftIdx + 1,
  `function fetchWithTimeout(url, ms) {`,
  `  return fetch(url, { signal: AbortSignal.timeout(ms) });`,
  `}`
);

// Remove any window.updatePreview lines that snuck in
sourceFnLines = sourceFnLines.filter(l => !l.startsWith('window.updatePreview'));

// Collect exported function names
const exportNames = ['shuffle', 'cleanWikiMeta', 'fetchWithTimeout', 'proxyImageUrl', 'cleanUrl'];
sourceFnLines.forEach(l => {
  const m = l.match(/^async function (fetch\w+)\(/);
  if (m && !exportNames.includes(m[1])) exportNames.push(m[1]);
});

const sourcesHeader = `'use strict';

function shuffle(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function cleanWikiMeta(str) {
  if (!str) return '';
  var cut = str.search(/<(div|table|p|ul|ol)\\b/i);
  if (cut > 0) str = str.slice(0, cut);
  str = str.replace(/<[^>]+>/g, '');
  str = str.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
           .replace(/&quot;/g, '"').replace(/&#(\\d+);/g, function(_, n){ return String.fromCharCode(+n); })
           .replace(/&nbsp;/g, ' ');
  return str.replace(/\\s+/g, ' ').trim();
}

// Node 22 native fetch — no proxy wrapper needed for server-side API calls
function fetchWithTimeout(url, ms) {
  return fetch(url, { signal: AbortSignal.timeout(ms) });
}

// Image URLs that need proxying for the browser to load them
// (AIC IIIF, Wikimedia TIFF thumbnails).  The server returns /proxy?url=...
// and the browser loads through our proxy route.
function proxyImageUrl(url) {
  return '/proxy?url=' + encodeURIComponent(url);
}

function cleanUrl(url) {
  if (!url) return '';
  if (url.toLowerCase().indexOf('/proxy?url=') === 0) {
    try { return decodeURIComponent(url.slice('/proxy?url='.length)); } catch(e) {}
  }
  return url;
}

`;

const sourcesJS = sourcesHeader
  + sourceFnLines.join('\n') + '\n\n'
  + `module.exports = { ${exportNames.join(', ')} };\n`;

fs.writeFileSync('src/sources.js', sourcesJS);
console.log('✓ src/sources.js  (' + sourcesJS.length + ' chars,', exportNames.length, 'exports)');
console.log('  Exports:', exportNames.join(', '));
