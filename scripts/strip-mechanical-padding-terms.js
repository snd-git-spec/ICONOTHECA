#!/usr/bin/env node
'use strict';
/**
 * Strip mechanical padding terms: "{themePhrase} {half}" / "{half} {themePhrase}"
 * where half appears as the paired fragment across >= MIN_THEMES distinct theme keys.
 * Run from repo root: node scripts/strip-mechanical-padding-terms.js [--dry-run]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.join(__dirname, '..');
const perThemeDir = path.join(repoRoot, 'src', 'config', 'terms', 'per-theme');
const MIN_THEMES = 15;
const dryRun = process.argv.includes('--dry-run');

function themePhrase(key) {
  return key.replace(/_/g, ' ').trim().toLowerCase();
}

function loadTermsArray(filePath, key) {
  const src = fs.readFileSync(filePath, 'utf8');
  if (/module\.exports\s*=\s*\{\s*terms:/.test(src) && !/module\.exports\s*=\s*\[\s/.test(src)) {
    return null;
  }
  const sandbox = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(src, sandbox, { filename: filePath });
  const mod = sandbox.module.exports;
  const arr = Array.isArray(mod) ? mod : mod && mod.terms;
  if (!Array.isArray(arr)) return null;
  return arr.map(String);
}

function collectHalves(files) {
  /** @type {Map<string, Set<string>>} */
  const halfToKeys = new Map();
  for (const f of files) {
    const key = path.basename(f, '.js');
    const phrase = themePhrase(key);
    const terms = loadTermsArray(path.join(perThemeDir, f), key);
    if (!terms) continue;
    const pfx = phrase + ' ';
    const sfx = ' ' + phrase;
    for (const t of terms) {
      const low = t.trim().toLowerCase();
      if (!low) continue;
      let half = null;
      if (low.startsWith(pfx)) half = low.slice(pfx.length);
      else if (low.endsWith(sfx)) half = low.slice(0, low.length - sfx.length);
      if (!half || !half.trim()) continue;
      if (!halfToKeys.has(half)) halfToKeys.set(half, new Set());
      halfToKeys.get(half).add(key);
    }
  }
  const templateHalves = new Set();
  for (const [half, keys] of halfToKeys) {
    if (keys.size >= MIN_THEMES) templateHalves.add(half);
  }
  return templateHalves;
}

function stripForKey(key, terms, templateHalves) {
  const phrase = themePhrase(key);
  const pfx = phrase + ' ';
  const sfx = ' ' + phrase;
  const out = [];
  let removed = 0;
  for (const t of terms) {
    const low = t.trim().toLowerCase();
    let half = null;
    if (low.startsWith(pfx)) half = low.slice(pfx.length);
    else if (low.endsWith(sfx)) half = low.slice(0, low.length - sfx.length);
    if (half && templateHalves.has(half)) {
      removed++;
      continue;
    }
    out.push(t.trim());
  }
  return { out, removed };
}

function writePerThemeJs(filePath, key, terms) {
  const header = `'use strict';
/**
 * Search terms — theme key: ${key}
 * Edit this file, then: node build-themes.js
 */
`;
  const body =
    'module.exports = [\n' +
    terms.map((t) => '  ' + JSON.stringify(t)).join(',\n') +
    '\n];\n';
  fs.writeFileSync(filePath, header + body, 'utf8');
}

function main() {
  const files = fs.readdirSync(perThemeDir).filter((f) => f.endsWith('.js')).sort();
  const templateHalves = collectHalves(files);
  console.log('Template halves (>= ' + MIN_THEMES + ' themes):', templateHalves.size);
  let totalRemoved = 0;
  let filesChanged = 0;
  for (const f of files) {
    const key = path.basename(f, '.js');
    const fp = path.join(perThemeDir, f);
    const terms = loadTermsArray(fp, key);
    if (!terms) continue;
    const { out, removed } = stripForKey(key, terms, templateHalves);
    if (removed === 0) continue;
    totalRemoved += removed;
    filesChanged++;
    console.log(key, 'removed', removed, 'of', terms.length, 'terms');
    if (!dryRun) writePerThemeJs(fp, key, out);
  }
  console.log('Files changed:', filesChanged, 'total terms removed:', totalRemoved, dryRun ? '(dry-run)' : '');
}

main();
