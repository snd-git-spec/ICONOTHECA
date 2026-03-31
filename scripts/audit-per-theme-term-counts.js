#!/usr/bin/env node
/**
 * Audit per-theme term strings: per-file export vs merged THEMES after build.
 * Also: MUST_MATCH count, Wikimedia categories flag, heuristic riskScore (higher = needs work).
 *
 * Usage:
 *   node scripts/audit-per-theme-term-counts.js
 *   node scripts/audit-per-theme-term-counts.js --min=20
 *   node scripts/audit-per-theme-term-counts.js --target=200 --csv=reports/theme-term-audit.csv
 *   node scripts/audit-per-theme-term-counts.js --no-merged   (only per-theme/*.js counts)
 *
 * Run `node build-themes.js` first so merged counts match production.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const perThemeDir = path.join(ROOT, 'src', 'config', 'terms', 'per-theme');
const jsonDir = path.join(ROOT, 'src', 'config', 'terms', 'per-theme-json');
const themesPath = path.join(ROOT, 'src', 'config', 'themes.js');

function argNum(name, def) {
  const a = process.argv.find((x) => x.startsWith(name + '='));
  if (!a) return def;
  const v = parseInt(a.slice(name.length + 1), 10);
  return Number.isFinite(v) ? v : def;
}

const min = argNum('--min', 20);
const target = argNum('--target', 200);
const noMerged = process.argv.includes('--no-merged');
const csvArg = process.argv.find((x) => x.startsWith('--csv='));
const csvPath = csvArg ? path.resolve(ROOT, csvArg.slice(6)) : path.join(ROOT, 'reports', 'theme-term-audit.csv');

function countInModule(filePath) {
  delete require.cache[require.resolve(filePath)];
  const mod = require(filePath);
  const arr = Array.isArray(mod) ? mod : mod && mod.terms;
  return Array.isArray(arr) ? arr.length : -1;
}

function loadThemesBundle() {
  if (noMerged) return null;
  try {
    delete require.cache[require.resolve(themesPath)];
    const m = require(themesPath);
    return {
      THEMES: m.THEMES || {},
      MUST_MATCH: m.MUST_MATCH || {},
      WIKIMEDIA_CATEGORIES: m.WIKIMEDIA_CATEGORIES || {},
    };
  } catch (e) {
    console.warn('Could not load src/config/themes.js:', e.message);
    console.warn('Run: node build-themes.js');
    return null;
  }
}

/** Higher = worse (prioritize content / pipeline follow-up). Merged terms are often capped ~200 — weight MUST_MATCH breadth + wiki more. */
function computeRiskScore(merged, mmCount, hasWiki) {
  let s = 0;
  if (merged == null) return 0;
  if (merged < 50) s += 40;
  else if (merged < 100) s += 22;
  else if (merged < target) s += 8;
  if (mmCount < 5) s += 45;
  else if (mmCount < 10) s += 28;
  else if (mmCount < 18) s += 14;
  else if (mmCount < 35) s += 5;
  s += Math.max(0, 12 - mmCount) * 2;
  if (!hasWiki) s += merged < 150 ? 18 : merged < 200 ? 10 : 4;
  return Math.round(s);
}

function main() {
  if (!fs.existsSync(perThemeDir)) {
    console.error('Missing', perThemeDir);
    process.exit(1);
  }

  const bundle = loadThemesBundle();
  const THEMES = bundle && bundle.THEMES;
  const MUST_MATCH = bundle && bundle.MUST_MATCH;
  const WIKIMEDIA_CATEGORIES = bundle && bundle.WIKIMEDIA_CATEGORIES || {};

  const perFileCounts = {};
  const files = fs.readdirSync(perThemeDir).filter((f) => f.endsWith('.js')).sort();
  let totalStrings = 0;

  for (const f of files) {
    const key = path.basename(f, '.js');
    const n = countInModule(path.join(perThemeDir, f));
    perFileCounts[key] = n;
    if (n >= 0) totalStrings += n;
  }

  const allKeys = THEMES ? Object.keys(THEMES).sort() : Object.keys(perFileCounts).sort();
  const rows = [];

  for (const key of allKeys) {
    const t = THEMES && THEMES[key];
    const merged = t && Array.isArray(t.terms) ? t.terms.length : THEMES ? 0 : null;
    const group = t && t.group ? t.group : '';
    const gap = merged != null ? Math.max(0, target - merged) : null;
    const jf = path.join(jsonDir, `${key}.json`);
    const hasJson = fs.existsSync(jf);
    const perFile = Object.prototype.hasOwnProperty.call(perFileCounts, key) ? perFileCounts[key] : -1;

    const mmArr = MUST_MATCH && MUST_MATCH[key];
    const mmCount = Array.isArray(mmArr) ? mmArr.length : 0;
    const hasWiki = !!WIKIMEDIA_CATEGORIES[key];
    const riskScore = THEMES ? computeRiskScore(merged, mmCount, hasWiki) : 0;

    rows.push({
      key,
      perFile,
      merged,
      group,
      hasJson,
      gap,
      mmCount,
      hasWiki,
      riskScore,
    });
  }

  rows.sort((a, b) => {
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    if (a.gap != null && b.gap != null && b.gap !== a.gap) return b.gap - a.gap;
    if (a.perFile !== b.perFile) return a.perFile - b.perFile;
    return a.key.localeCompare(b.key);
  });

  console.log(`Per-theme JS modules: ${files.length}`);
  console.log(`THEMES keys (merged): ${THEMES ? Object.keys(THEMES).length : 'n/a'}`);
  console.log(`Total term strings (sum of per-file arrays): ${totalStrings}`);
  if (THEMES) {
    const below = rows.filter((r) => r.merged != null && r.merged < target);
    console.log(`Merged terms in THEMES (after build): target < ${target}: ${below.length} themes`);
  }
  console.log(`Sparse per-file only (< ${min} terms in per-theme/*.js): ${rows.filter((r) => r.perFile >= 0 && r.perFile < min).length}\n`);

  const show = (r) => {
    const g = r.gap != null ? ` gap=${r.gap}` : '';
    const m = r.merged != null ? ` merged=${r.merged}` : '';
    const json = r.hasJson ? ' [json]' : '';
    const mm = ` mm=${r.mmCount}`;
    const w = r.hasWiki ? ' wiki' : '';
    const rs = ` risk=${r.riskScore}`;
    return `  ${r.perFile}\t${r.key}${m}${g}${mm}${w}${rs}${json}`;
  };

  console.log('--- Highest risk score (top 30) ---');
  rows.slice(0, 30).forEach((r) => console.log(show(r)));

  console.log('\n--- Largest gap to merged target (top 25) ---');
  rows
    .filter((r) => r.gap != null)
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 25)
    .forEach((r) => console.log(show(r)));

  console.log('\n--- Sparse per-file (first 40, by count) ---');
  const sparse = rows.filter((r) => r.perFile >= 0 && r.perFile < min).sort((a, b) => a.perFile - b.perFile);
  sparse.slice(0, 40).forEach((r) => console.log(show(r)));
  if (sparse.length > 40) console.log(`  … and ${sparse.length - 40} more`);

  const reportDir = path.dirname(csvPath);
  if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true });

  const esc = (s) => {
    const t = String(s ?? '');
    if (/[",\n]/.test(t)) return `"${t.replace(/"/g, '""')}"`;
    return t;
  };
  const header = [
    'key',
    'group',
    'perFileTerms',
    'mergedTerms',
    'mustMatchCount',
    'hasWikimediaCategories',
    'riskScore',
    `gapTo${target}`,
    'hasJsonOverride',
  ];
  const lines = [header.join(',')];
  for (const r of rows.sort((a, b) => a.key.localeCompare(b.key))) {
    lines.push(
      [
        esc(r.key),
        esc(r.group),
        r.perFile >= 0 ? r.perFile : '',
        r.merged != null ? r.merged : '',
        r.mmCount,
        r.hasWiki ? 'yes' : 'no',
        r.riskScore,
        r.gap != null ? r.gap : '',
        r.hasJson ? 'yes' : 'no',
      ].join(',')
    );
  }
  fs.writeFileSync(csvPath, lines.join('\n') + '\n', 'utf8');
  console.log(`\nWrote ${path.relative(ROOT, csvPath)}`);

  // Group summary by risk (mean risk per group)
  if (THEMES) {
    const byGroup = {};
    for (const r of rows) {
      const g = r.group || '(no group)';
      if (!byGroup[g]) byGroup[g] = { sum: 0, n: 0, max: 0 };
      byGroup[g].sum += r.riskScore;
      byGroup[g].n += 1;
      if (r.riskScore > byGroup[g].max) byGroup[g].max = r.riskScore;
    }
    const groupSummaryPath = path.join(reportDir, 'theme-group-risk-summary.txt');
    const groupLines = Object.keys(byGroup)
      .sort((a, b) => {
        const ma = byGroup[a].sum / byGroup[a].n;
        const mb = byGroup[b].sum / byGroup[b].n;
        return mb - ma;
      })
      .map((g) => {
        const x = byGroup[g];
        const avg = (x.sum / x.n).toFixed(1);
        return `${g}\tthemes=${x.n}\tavgRisk=${avg}\tmaxRisk=${x.max}`;
      });
    fs.writeFileSync(groupSummaryPath, groupLines.join('\n') + '\n', 'utf8');
    console.log(`Wrote ${path.relative(ROOT, groupSummaryPath)}`);

    const topGapsPath = path.join(reportDir, 'theme-audit-top-gaps.md');
    const md = [
      '# Theme audit — highest risk (singular-search focus)',
      '',
      'Run `node build-themes.js` then `node scripts/audit-per-theme-term-counts.js`.',
      '',
      '## Top 40 by riskScore',
      '',
      '| key | group | merged | mm | wiki | risk |',
      '|-----|-------|--------|----|----|------|',
      ...rows.slice(0, 40).map((r) =>
        `| ${r.key} | ${(r.group || '').replace(/\|/g, ' ')} | ${r.merged} | ${r.mmCount} | ${r.hasWiki ? 'y' : 'n'} | ${r.riskScore} |`
      ),
      '',
      '## Groups by average risk (higher = prioritize family batch fixes)',
      '',
      ...groupLines.slice(0, 25).map((l) => `- ${l}`),
      '',
    ].join('\n');
    fs.writeFileSync(topGapsPath, md, 'utf8');
    console.log(`Wrote ${path.relative(ROOT, topGapsPath)}`);
  }
}

main();
