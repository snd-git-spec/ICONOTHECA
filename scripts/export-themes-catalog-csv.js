#!/usr/bin/env node
'use strict';
/**
 * Single CSV of all theme keys: section, key, label, in_checkbox_ui
 *   node scripts/export-themes-catalog-csv.js
 * Output: reports/themes-catalog.csv
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'reports', 'themes-catalog.csv');
const SNIPPET = path.join(ROOT, 'public', 'themes-snippet.html');
const CSV_PATH = path.join(ROOT, 'THE ICONOTHECA — Thematic Parameters & Search Terms.csv');
const { parseIconothecaThemeCsvLines } = require('../src/config/parse-iconotheca-theme-csv.js');

function humanizeKey(k) {
  return String(k)
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function csvCell(s) {
  if (s == null || s === '') return '';
  const t = String(s);
  if (/[",\n\r]/.test(t)) return '"' + t.replace(/"/g, '""') + '"';
  return t;
}

function parseSnippet(html) {
  const orderedSections = [];
  const uiByKey = Object.create(null);
  const re =
    /<div class="theme-section-label">([^<]+)<\/div>\s*([\s\S]*?)(?=<div class="theme-section-label">|$)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const name = m[1].replace(/&amp;/g, '&').trim();
    orderedSections.push(name);
    const block = m[2];
    const labRe =
      /<label><input[^>]+value="([^"]+)"[^>]*>\s*([^<]+)<\/label>/g;
    let lm;
    while ((lm = labRe.exec(block)) !== null) {
      const key = lm[1];
      const label = lm[2]
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'")
        .trim();
      uiByKey[key] = { section: name, label };
    }
  }
  return { orderedSections, uiByKey };
}

function parseSourceCsv() {
  const lines = fs.readFileSync(CSV_PATH, 'utf8').split('\n').filter(Boolean);
  const parsed = parseIconothecaThemeCsvLines(lines.slice(1));
  const byKey = Object.create(null);
  for (const { section, key, label } of parsed) {
    byKey[key] = { section, label };
  }
  return byKey;
}

const html = fs.readFileSync(SNIPPET, 'utf8');
const { orderedSections, uiByKey } = parseSnippet(html);
const csvByKey = parseSourceCsv();
delete require.cache[require.resolve(path.join(ROOT, 'src', 'config', 'themes.js'))];
const { THEMES } = require(path.join(ROOT, 'src', 'config', 'themes.js'));
const allKeys = Object.keys(THEMES);

const rows = allKeys.map((key) => {
  const ui = uiByKey[key];
  const csv = csvByKey[key];
  const section = (ui && ui.section) || (csv && csv.section) || '';
  const label = (ui && ui.label) || (csv && csv.label) || humanizeKey(key);
  const inUi = ui ? 'yes' : 'no';
  return { key, section, label, inUi };
});

rows.sort((a, b) => {
  const ai = orderedSections.indexOf(a.section);
  const bi = orderedSections.indexOf(b.section);
  const aKnown = ai >= 0;
  const bKnown = bi >= 0;
  if (aKnown && bKnown && ai !== bi) return ai - bi;
  if (aKnown !== bKnown) return aKnown ? -1 : 1;
  if (a.section !== b.section) return a.section.localeCompare(b.section);
  return a.key.localeCompare(b.key);
});

const header = ['section', 'key', 'label', 'in_checkbox_ui'];
const linesOut = [
  header.join(','),
  ...rows.map((r) =>
    [csvCell(r.section), csvCell(r.key), csvCell(r.label), csvCell(r.inUi)].join(',')
  ),
];

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, linesOut.join('\n') + '\n', 'utf8');
console.log('Wrote', OUT, '(' + rows.length + ' rows)');
