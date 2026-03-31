'use strict';

/**
 * Etsy seller CSV export (multiline quoted fields).
 * @see https://www.etsy.com/your/shops/me/tools/download
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_SHOP_NAME = 'CREA888ION';

/** RFC 4180 CSV with quoted fields containing newlines. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let i = 0;
  let inQuotes = false;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ',') {
      row.push(cell);
      cell = '';
      i++;
      continue;
    }
    if (c === '\r') {
      i++;
      continue;
    }
    if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
      continue;
    }
    cell += c;
    i++;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function colIndex(headerRow, name) {
  const i = headerRow.indexOf(name);
  return i >= 0 ? i : -1;
}

function priceLabel(currency, priceStr) {
  const cur = (currency || 'GBP').toUpperCase().trim();
  const p = String(priceStr || '').trim();
  if (!p) return '';
  if (cur === 'GBP') return '£' + p;
  const sym = { USD: '$', EUR: '€' }[cur];
  if (sym) return sym + p;
  return cur + ' ' + p;
}

function shopSearchUrl(shopName, title) {
  const q = encodeURIComponent(String(title || '').trim().slice(0, 200));
  return 'https://www.etsy.com/shop/' + encodeURIComponent(shopName) + '?search_query=' + q;
}

/**
 * @param {string[][]} rows
 * @param {string} shopName
 * @returns {Array<{ title, description, priceLabel, imageUrl, url }>}
 */
function rowsToListings(rows, shopName) {
  if (!rows.length) return [];
  const h = rows[0];
  const ti = colIndex(h, 'TITLE');
  const di = colIndex(h, 'DESCRIPTION');
  const pi = colIndex(h, 'PRICE');
  const ci = colIndex(h, 'CURRENCY_CODE');
  const ii = colIndex(h, 'IMAGE1');
  if (ti < 0 || ii < 0) return [];

  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const title = (row[ti] || '').trim();
    if (!title) continue;
    const descRaw = di >= 0 ? row[di] || '' : '';
    const description = String(descRaw)
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500);
    const price = pi >= 0 ? row[pi] : '';
    const currency = ci >= 0 ? row[ci] : 'GBP';
    const imageUrl = (row[ii] || '').trim();
    out.push({
      title,
      description,
      priceLabel: priceLabel(currency, price),
      imageUrl,
      url: shopSearchUrl(shopName, title),
    });
  }
  return out;
}

const CSV_PATH = path.join(__dirname, '..', 'data', 'etsy-listings.csv');
/** Legacy JSON override file (optional fallback). */
const LISTING_URLS_JSON_PATH = path.join(__dirname, '..', 'data', 'etsy-listing-urls.json');
/** Primary: two-column spreadsheet Title | URL (first sheet). */
const LISTING_URLS_XLS_PATH = path.join(__dirname, '..', 'data', 'etsy-listing-urls.xls');

function loadListingUrlOverridesFromXls(filePath) {
  let XLSX;
  try {
    XLSX = require('xlsx');
  } catch {
    return null;
  }
  let wb;
  try {
    wb = XLSX.readFile(filePath);
  } catch {
    return null;
  }
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  const byTitle = {};
  let start = 0;
  if (
    rows.length &&
    String(rows[0][0] || '')
      .toLowerCase()
      .trim() === 'title'
  ) {
    start = 1;
  }
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    const title = String(row[0] || '').trim();
    const url = String(row[1] || '').trim();
    if (!title || !url) continue;
    byTitle[title] = url;
  }
  return Object.keys(byTitle).length ? byTitle : null;
}

function loadListingUrlOverrides() {
  if (fs.existsSync(LISTING_URLS_XLS_PATH)) {
    const fromXls = loadListingUrlOverridesFromXls(LISTING_URLS_XLS_PATH);
    if (fromXls) return fromXls;
  }
  if (fs.existsSync(LISTING_URLS_JSON_PATH)) {
    try {
      const o = JSON.parse(fs.readFileSync(LISTING_URLS_JSON_PATH, 'utf8'));
      const map = o && o.byTitle;
      return map && typeof map === 'object' ? map : null;
    } catch {
      return null;
    }
  }
  return null;
}

function applyListingUrlOverrides(listings, byTitle) {
  if (!byTitle) return listings;
  return listings.map((L) => {
    const u = byTitle[L.title];
    return u ? { ...L, url: u } : L;
  });
}

function readListingsFromCsvFile(shopName) {
  if (!fs.existsSync(CSV_PATH)) return null;
  let raw;
  try {
    raw = fs.readFileSync(CSV_PATH, 'utf8');
  } catch {
    return null;
  }
  const rows = parseCsv(raw);
  let listings = rowsToListings(rows, shopName || DEFAULT_SHOP_NAME);
  listings = applyListingUrlOverrides(listings, loadListingUrlOverrides());
  if (!listings.length) return null;
  let mtimeMs = Date.now();
  try {
    mtimeMs = fs.statSync(CSV_PATH).mtimeMs;
  } catch (_) {}
  return {
    listings,
    cached: false,
    fetchedAt: mtimeMs,
    shopId: null,
    configured: true,
    source: 'csv',
  };
}

module.exports = {
  parseCsv,
  rowsToListings,
  readListingsFromCsvFile,
  applyListingUrlOverrides,
  loadListingUrlOverrides,
  CSV_PATH,
  LISTING_URLS_JSON_PATH,
  LISTING_URLS_XLS_PATH,
  shopSearchUrl,
};
