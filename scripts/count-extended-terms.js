#!/usr/bin/env node
/**
 * Quick sanity check: how many themes and strings load-extended-terms sees.
 * Same source as build-themes.js (per-theme/*.js + optional per-theme-json).
 *
 *   node scripts/count-extended-terms.js
 *   node scripts/count-extended-terms.js alchemy theosophy
 */
'use strict';

const path = require('path');
const { loadExtendedTerms } = require(path.join(__dirname, '..', 'src', 'config', 'load-extended-terms.js'));

const root = path.join(__dirname, '..');
const { EXTENDED_TERMS, perThemeModules, jsonOverrides, warnings } = loadExtendedTerms(root);
warnings.forEach((w) => console.warn(w));

const keys = Object.keys(EXTENDED_TERMS).sort();
const totalStrings = keys.reduce((n, k) => n + (EXTENDED_TERMS[k] || []).length, 0);
const byLen = keys.map((k) => [k, (EXTENDED_TERMS[k] || []).length]).sort((a, b) => b[1] - a[1]);

console.log('Themes with extended lists:', keys.length);
console.log('Loaded from per-theme/*.js:', perThemeModules);
console.log('JSON overrides:', jsonOverrides);
console.log('Total search strings:', totalStrings);
console.log('Median terms/theme:', byLen[Math.floor(byLen.length / 2)][1]);

const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (only.length) {
  only.forEach((k) => {
    const n = (EXTENDED_TERMS[k] || []).length;
    console.log(`  ${k}: ${n} terms`);
  });
} else {
  console.log('\nTop 15 by count:');
  byLen.slice(0, 15).forEach(([k, n]) => console.log(`  ${n}\t${k}`));
  console.log('\nLowest 10:');
  byLen.slice(-10).forEach(([k, n]) => console.log(`  ${n}\t${k}`));
}
