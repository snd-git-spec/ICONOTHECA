#!/usr/bin/env node
'use strict';
/**
 * One-off / utility: convert data/etsy-listing-urls.json → data/etsy-listing-urls.xls
 * Usage: node scripts/etsy-listing-urls-json-to-xls.js [path-to.json] [path-out.xls]
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const inPath = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data', 'etsy-listing-urls.json'));
const outPath = path.resolve(process.argv[3] || path.join(__dirname, '..', 'data', 'etsy-listing-urls.xls'));

const raw = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const byTitle = raw.byTitle || raw;
const rows = [['Title', 'URL']];
for (const [title, url] of Object.entries(byTitle)) {
  if (title.startsWith('_')) continue;
  rows.push([title, url]);
}

const wb = XLSX.utils.book_new();
const ws = XLSX.utils.aoa_to_sheet(rows);
XLSX.utils.book_append_sheet(wb, ws, 'Listings');
XLSX.writeFile(wb, outPath, { bookType: 'xls' });
console.log('Wrote', outPath, '(' + (rows.length - 1) + ' listings)');
