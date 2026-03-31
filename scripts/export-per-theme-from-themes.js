#!/usr/bin/env node
/**
 * One module per theme button: writes src/config/terms/per-theme/<key>.js from the
 * current built src/config/themes.js (full merged terms: extended + previous build + CSV merge).
 *
 * Run after a good build when themes.js has the lists you want to freeze into files.
 *
 *   node scripts/export-per-theme-from-themes.js
 *   node scripts/export-per-theme-from-themes.js --dry-run
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const THEMES_PATH = path.join(ROOT, 'src', 'config', 'themes.js');
const OUT_DIR = path.join(ROOT, 'src', 'config', 'terms', 'per-theme');

function main() {
  const dry = process.argv.includes('--dry-run');
  delete require.cache[require.resolve(THEMES_PATH)];
  const { THEMES } = require(THEMES_PATH);
  const keys = Object.keys(THEMES).sort();

  if (!keys.length) {
    console.error('No themes in themes.js');
    process.exit(1);
  }

  if (!dry && !fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }

  let files = 0;
  let totalTerms = 0;
  for (const key of keys) {
    const terms = Array.isArray(THEMES[key].terms) ? THEMES[key].terms : [];
    totalTerms += terms.length;
    const label = String(THEMES[key].label || '').replace(/\*\//g, '');

    const body = `'use strict';
/**
 * Search terms — theme key: ${key}
 * Label: ${label}
 * Edit this file, then: node build-themes.js
 */
module.exports = ${JSON.stringify(terms, null, 2)};
`;

    const outPath = path.join(OUT_DIR, `${key}.js`);
    if (dry) {
      console.log('would write', outPath, `(${terms.length} terms)`);
    } else {
      fs.writeFileSync(outPath, body, 'utf8');
    }
    files += 1;
  }

  console.log(
    dry ? '[dry-run]' : 'Wrote',
    files,
    'files →',
    OUT_DIR,
    '|',
    totalTerms,
    'total term strings (deduped per theme in build)'
  );
}

main();
