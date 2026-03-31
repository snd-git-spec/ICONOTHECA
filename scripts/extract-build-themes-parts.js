#!/usr/bin/env node
/**
 * One-shot: slice large const blocks out of build-themes.js into src/config/build-parts/.
 * Re-run if you manually edit line numbers after big edits to build-themes.js.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build-themes.js');
const OUT = path.join(ROOT, 'src', 'config', 'build-parts');

// 1-based line numbers (inclusive), as in your editor
const RANGES = {
  'anchor-overrides.js': [
    [107, 1305],
    [1311, 1468],
  ],
  'must-match-overrides.js': [[1470, 2468]],
  'merge-into.js': [[2471, 2650]],
  'new-rows.js': [[2694, 3275]],
};

function sliceLines(text, startLine, endLine) {
  const lines = text.split(/\r?\n/);
  return lines.slice(startLine - 1, endLine).join('\n');
}

function main() {
  const text = fs.readFileSync(BUILD, 'utf8');
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

  for (const [fname, ranges] of Object.entries(RANGES)) {
    const chunks = ranges.map(([a, b]) => sliceLines(text, a, b));
    const body = chunks.join('\n\n');
    const exportName = fname.replace('.js', '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const key =
      fname === 'anchor-overrides.js'
        ? 'ANCHOR_OVERRIDES'
        : fname === 'must-match-overrides.js'
          ? 'MUST_MATCH_OVERRIDES'
          : fname === 'merge-into.js'
            ? 'MERGE_INTO'
            : 'NEW_ROWS';
    const outPath = path.join(OUT, fname);
    const wrapped = `'use strict';\n/**\n * Extracted from build-themes.js — edit here or re-run scripts/extract-build-themes-parts.js\n */\n${body}\n\nmodule.exports = { ${key} };\n`;
    fs.writeFileSync(outPath, wrapped, 'utf8');
    console.log('Wrote', outPath);
  }
}

main();
