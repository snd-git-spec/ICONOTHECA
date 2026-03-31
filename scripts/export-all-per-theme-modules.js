#!/usr/bin/env node
/**
 * @deprecated Use `node scripts/export-per-theme-from-themes.js` instead.
 * That script writes **all** theme keys (including empty arrays); this one skips themes
 * with zero terms and uses a slightly different header.
 *
 * Writes one module per theme from the *built* src/config/themes.js merged term lists.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const THEMES_JS = path.join(ROOT, 'src', 'config', 'themes.js');
const OUT_DIR = path.join(ROOT, 'src', 'config', 'terms', 'per-theme');

function safeKey(k) {
  return String(k).replace(/[/\\:*?"<>|]/g, '_');
}

function main() {
  console.warn(
    '[deprecated] Prefer: node scripts/export-per-theme-from-themes.js (writes all keys, including empty)\n'
  );
  if (!fs.existsSync(THEMES_JS)) {
    console.error('Missing', THEMES_JS, '— run node build-themes.js first.');
    process.exit(1);
  }
  try {
    delete require.cache[require.resolve(THEMES_JS)];
  } catch (_) {}
  const { THEMES } = require(THEMES_JS);
  if (!THEMES || typeof THEMES !== 'object') {
    console.error('themes.js has no THEMES');
    process.exit(1);
  }

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const keys = Object.keys(THEMES).sort();
  let n = 0;
  let total = 0;
  for (const key of keys) {
    const terms = THEMES[key] && THEMES[key].terms;
    if (!Array.isArray(terms) || terms.length === 0) continue;

    const arr = terms.map((t) => String(t));
    total += arr.length;
    const file = path.join(OUT_DIR, `${safeKey(key)}.js`);
    const header = `'use strict';\n/**\n * Search terms — theme: ${key}\n * Exported from themes.js — edit freely, then: node build-themes.js\n */\n`;
    const data = JSON.stringify(arr, null, 2);
    fs.writeFileSync(file, `${header}module.exports = ${data};\n`, 'utf8');
    n++;
  }

  console.log(`Wrote ${n} files → ${OUT_DIR}`);
  console.log(
    `Total term strings: ${total}` +
      (n ? ` (avg ${Math.round(total / n)} per written file)` : ' (no non-empty themes)')
  );
}

main();
