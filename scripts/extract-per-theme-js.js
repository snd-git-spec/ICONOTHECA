#!/usr/bin/env node
/**
 * One-time migration: split terms-extended.js into src/config/terms/per-theme/<key>.js
 * Each file: module.exports = [ 'term', ... ];
 *
 * Replaces terms-extended.js with a stub (empty EXTENDED_TERMS).
 *
 * Usage: node scripts/extract-per-theme-js.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TERMS_PATH = path.join(ROOT, 'src', 'config', 'terms-extended.js');
const OUT_DIR = path.join(ROOT, 'src', 'config', 'terms', 'per-theme');

const STUB = `'use strict';
/**
 * Extended terms live in one module per theme:
 *   src/config/terms/per-theme/<themeKey>.js
 * Each file: module.exports = [ 'search phrase', ... ];
 *
 * Optional overrides: src/config/terms/per-theme-json/<themeKey>.json (applied after JS).
 * Rebuild: node build-themes.js
 */
module.exports = { EXTENDED_TERMS: {} };
`;

function safeFileBase(themeKey) {
  return String(themeKey).replace(/[/\\:*?"<>|]/g, '_');
}

function main() {
  if (!fs.existsSync(TERMS_PATH)) {
    console.error('Missing', TERMS_PATH);
    process.exit(1);
  }

  try {
    delete require.cache[require.resolve(TERMS_PATH)];
  } catch (_) {}

  const { EXTENDED_TERMS } = require(TERMS_PATH);
  if (!EXTENDED_TERMS || typeof EXTENDED_TERMS !== 'object') {
    console.error('terms-extended.js must export { EXTENDED_TERMS }');
    process.exit(1);
  }

  const keys = Object.keys(EXTENDED_TERMS).filter((k) => Array.isArray(EXTENDED_TERMS[k]));
  if (keys.length === 0) {
    console.error('No theme arrays found — already migrated? (EXTENDED_TERMS empty)');
    process.exit(1);
  }

  if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }

  let total = 0;
  for (const key of keys.sort()) {
    const arr = EXTENDED_TERMS[key];
    const base = safeFileBase(key);
    const filePath = path.join(OUT_DIR, `${base}.js`);
    const body = JSON.stringify(arr, null, 2);
    const src =
      `'use strict';\n/**\n * Extended search terms — theme key: ${key}\n * Edit this file, then: node build-themes.js\n */\nmodule.exports = ${body};\n`;
    fs.writeFileSync(filePath, src, 'utf8');
    total += arr.length;
    console.log('wrote', path.relative(ROOT, filePath), `(${arr.length} terms)`);
  }

  fs.writeFileSync(TERMS_PATH, STUB, 'utf8');
  console.log('\nStubbed', path.relative(ROOT, TERMS_PATH));
  console.log('Done:', keys.length, 'themes,', total, 'terms →', path.relative(ROOT, OUT_DIR));
}

main();
