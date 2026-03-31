#!/usr/bin/env node
'use strict';
/**
 * Full search diagnostics without the HTTP server.
 * Example: node scripts/iconothica-search-report.js --themes alchemy,astrology --count 48 --source all
 * Flags: --pretty --no-results --trace
 */
const path = require('path');
const { doSearch } = require(path.join(__dirname, '..', 'src', 'search.js'));

function parseArgs(argv) {
  const out = { themes: '', count: 24, source: 'all', pretty: false, noResults: false, trace: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pretty') out.pretty = true;
    else if (a === '--no-results') out.noResults = true;
    else if (a === '--trace') out.trace = true;
    else if (a === '--themes' && argv[i + 1]) out.themes = argv[++i];
    else if (a === '--count' && argv[i + 1]) out.count = parseInt(argv[++i], 10);
    else if (a === '--source' && argv[i + 1]) out.source = argv[++i];
  }
  return out;
}

function stripResults(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const o = Object.assign({}, payload);
  if (Array.isArray(o.results)) {
    o.results = {
      n: o.results.length,
      sampleTitles: o.results.slice(0, 12).map((w) => (w && w.title ? String(w.title).slice(0, 120) : '')),
    };
  }
  return o;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.themes || !String(args.themes).trim()) {
    console.error('Usage: node scripts/iconothica-search-report.js --themes key1,key2 --count 48 --source all [--pretty] [--no-results] [--trace]');
    process.exit(1);
  }
  const themes = args.themes.split(',').map((s) => s.trim()).filter(Boolean);
  const result = await doSearch({
    themes,
    count: args.count,
    source: args.source,
    traceApi: args.trace,
  });
  const out = args.noResults ? stripResults(result) : result;
  const json = args.pretty ? JSON.stringify(out, null, 2) : JSON.stringify(out);
  process.stdout.write(json + '\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
