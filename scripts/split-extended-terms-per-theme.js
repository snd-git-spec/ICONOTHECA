#!/usr/bin/env node
/**
 * Split EXTENDED_TERMS into one file per theme (JSON or JS module).
 *
 * Loads the same merged object as build-themes.js:
 * terms-extended.js stub + every terms/per-theme/*.js + optional per-theme-json/*.json.
 *
 * Usage:
 *   node scripts/split-extended-terms-per-theme.js
 *   node scripts/split-extended-terms-per-theme.js --format=js --out=src/config/terms/per-theme
 *   node scripts/split-extended-terms-per-theme.js --out=/tmp/theme-terms
 *
 * Default: JSON files under src/config/terms/per-theme-json/
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { loadExtendedTerms } = require(path.join(ROOT, 'src', 'config', 'load-extended-terms.js'));

function parseArgs() {
  const args = process.argv.slice(2);
  let format = 'json';
  let outRel = path.join('src', 'config', 'terms', 'per-theme-json');
  for (const a of args) {
    if (a.startsWith('--format=')) format = a.slice('--format='.length).toLowerCase();
    else if (a.startsWith('--out=')) outRel = a.slice('--out='.length);
  }
  if (format !== 'json' && format !== 'js') {
    console.error('Use --format=json or --format=js');
    process.exit(1);
  }
  const outputDir = path.isAbsolute(outRel) ? outRel : path.join(ROOT, outRel);
  return { format, outputDir };
}

function safeFileBase(themeKey) {
  return String(themeKey).replace(/[/\\:*?"<>|]/g, '_');
}

function main() {
  const { format, outputDir } = parseArgs();

  const { EXTENDED_TERMS, jsonOverrides, perThemeModules, warnings } = loadExtendedTerms(ROOT);
  warnings.forEach((w) => console.warn(w));
  if (perThemeModules) {
    console.log(`(from ${perThemeModules} per-theme/*.js modules + base + JSON)\n`);
  } else if (jsonOverrides) {
    console.log(`(merged ${jsonOverrides} per-theme-json overrides)\n`);
  }
  if (!EXTENDED_TERMS || typeof EXTENDED_TERMS !== 'object') {
    console.error('No EXTENDED_TERMS loaded.');
    process.exit(1);
  }

  const keys = Object.keys(EXTENDED_TERMS).sort();
  if (keys.length === 0) {
    console.error('EXTENDED_TERMS has no keys.');
    process.exit(1);
  }

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  let totalTerms = 0;
  keys.forEach((themeKey) => {
    const arr = EXTENDED_TERMS[themeKey];
    if (!Array.isArray(arr)) {
      console.warn('Skip non-array key:', themeKey);
      return;
    }
    totalTerms += arr.length;
    const base = safeFileBase(themeKey);
    const ext = format === 'json' ? 'json' : 'js';
    const filePath = path.join(outputDir, `${base}.${ext}`);

    if (format === 'json') {
      fs.writeFileSync(filePath, JSON.stringify(arr, null, 2) + '\n', 'utf8');
    } else {
      const body = JSON.stringify(arr, null, 2);
      const src = `'use strict';\n/**\n * Auto-generated: node scripts/split-extended-terms-per-theme.js --format=js\n * Theme: ${themeKey}\n */\nmodule.exports = ${body};\n`;
      fs.writeFileSync(filePath, src, 'utf8');
    }

    console.log('✅', filePath, `(${arr.length} terms)`);
  });

  console.log('\nDone:', keys.length, 'themes,', totalTerms, 'total term lines →', outputDir);
}

main();
