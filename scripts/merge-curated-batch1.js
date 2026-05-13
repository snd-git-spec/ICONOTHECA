#!/usr/bin/env node
'use strict';
/**
 * Merge scripts/data/curated-batch1.json into per-theme modules (case-insensitive dedupe).
 *   node scripts/merge-curated-batch1.js
 * Then: node build-themes.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(__dirname, 'data', 'curated-batch1.json');
const PER_THEME = path.join(ROOT, 'src', 'config', 'terms', 'per-theme');

const LABELS = {
  slavic: 'Slavic Antiquity · Myth & Early Art',
  slavic_mythology: 'Slavic & Folklore Mythology',
  norse_mythology: 'Norse & Germanic Mythology',
  persian: 'Persian & Zoroastrian',
  ancient_egypt: 'Ancient Egyptian',
  astrology: 'Astrology & Astronomical Art',
  gnostic: 'Gnosticism & Mystery Cults',
};

function mergeDedupe(existing, additions) {
  const seen = new Set();
  const out = [];
  for (const t of existing) {
    const s = String(t).trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  for (const t of additions) {
    const s = String(t).trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

function writeModule(filePath, key, label, terms) {
  const lines = [
    "'use strict';",
    '/**',
    ` * Search terms — theme key: ${key}`,
    ` * Label: ${label}`,
    ' * Curated batch 1 expansion — node build-themes.js after edit',
    ' */',
    'module.exports = [',
  ];
  for (let i = 0; i < terms.length; i++) {
    const comma = i < terms.length - 1 ? ',' : '';
    lines.push('  ' + JSON.stringify(terms[i]) + comma);
  }
  lines.push('];', '');
  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
}

const batch = JSON.parse(fs.readFileSync(DATA, 'utf8'));

for (const key of Object.keys(batch)) {
  const label = LABELS[key];
  if (!label) {
    console.warn('skip unknown key', key);
    continue;
  }
  const filePath = path.join(PER_THEME, key + '.js');
  if (!fs.existsSync(filePath)) {
    console.warn('missing file', filePath);
    continue;
  }
  delete require.cache[require.resolve(filePath)];
  const mod = require(filePath);
  const existing = Array.isArray(mod) ? mod : mod && mod.terms;
  if (!Array.isArray(existing)) {
    console.warn('bad export', key);
    continue;
  }
  const additions = batch[key];
  if (!Array.isArray(additions)) continue;
  const merged = mergeDedupe(existing, additions);
  const before = existing.length;
  const added = merged.length - before;
  writeModule(filePath, key, label, merged);
  console.log(key, 'was', before, 'now', merged.length, '(+' + added + ' new)');
}
