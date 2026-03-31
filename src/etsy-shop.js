'use strict';
/**
 * Etsy Open API v3 — active shop listings with file cache.
 * Env: ETSY_KEYSTRING, ETSY_ACCESS_TOKEN, and either ETSY_SHOP_ID or ETSY_SHOP_NAME
 * @see https://developers.etsy.com/documentation/
 */

const fs = require('fs');
const https = require('https');
const path = require('path');

const { readListingsFromCsvFile } = require('./etsy-csv');

const API = 'api.etsy.com';
const CACHE_PATH = path.join(__dirname, '..', 'data', 'etsy-cache.json');
const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_SHOP_NAME = 'CREA888ION';

function getEnv(name, fallback) {
  const v = process.env[name];
  return v != null && String(v).trim() !== '' ? String(v).trim() : fallback;
}

/** Etsy expects x-api-key: keystring:shared_secret (shared secret required from Feb 2026). */
function apiKeyHeader() {
  const ks = getEnv('ETSY_KEYSTRING', '');
  const sec = getEnv('ETSY_SHARED_SECRET', '');
  if (!ks) return '';
  return sec ? ks + ':' + sec : ks;
}

function httpsJson(method, pathname) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: API,
      path: pathname,
      method,
      headers: {
        'x-api-key': apiKeyHeader(),
        Authorization: 'Bearer ' + getEnv('ETSY_ACCESS_TOKEN', ''),
        Accept: 'application/json',
        'User-Agent': 'IconothecaShop/1.0',
      },
    };
    const tok = getEnv('ETSY_ACCESS_TOKEN', '');
    if (!apiKeyHeader() || !tok) {
      reject(new Error('Etsy credentials missing'));
      return;
    }
    const req = https.request(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let data;
        try {
          data = JSON.parse(body);
        } catch (e) {
          reject(new Error('Etsy invalid JSON: ' + res.statusCode));
          return;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(
            new Error(
              data && data.error
                ? String(data.error)
                : 'Etsy HTTP ' + res.statusCode + ': ' + body.slice(0, 200)
            )
          );
          return;
        }
        resolve(data);
      });
    });
    req.on('error', reject);
    req.setTimeout(25000, () => {
      req.destroy();
      reject(new Error('Etsy timeout'));
    });
    req.end();
  });
}

function normalizeListing(row) {
  if (!row || typeof row !== 'object') return null;
  const id = row.listing_id;
  const title = row.title || 'Untitled';
  const url = row.url || (id ? 'https://www.etsy.com/listing/' + id : '');
  let imageUrl = '';
  const imgs = row.images || row.Images;
  if (Array.isArray(imgs) && imgs.length) {
    const im = imgs[0];
    imageUrl =
      (im && (im.url_fullxfull || im.url_570xN || im.url_170x135 || im.url_75x75)) || '';
  }
  let priceStr = '';
  const p = row.price;
  if (p && typeof p.amount === 'number' && typeof p.divisor === 'number' && p.divisor > 0) {
    const n = p.amount / p.divisor;
    const cur = (p.currency_code || 'GBP').toUpperCase();
    priceStr = cur === 'GBP' ? '£' + n.toFixed(2) : cur + ' ' + n.toFixed(2);
  }
  const desc = row.description || '';
  return {
    listingId: id,
    title,
    url,
    imageUrl,
    priceLabel: priceStr,
    description: String(desc).replace(/<[^>]*>/g, '').slice(0, 500),
  };
}

async function resolveShopId() {
  const direct = getEnv('ETSY_SHOP_ID', '');
  if (direct && /^\d+$/.test(direct)) return direct;
  const name = getEnv('ETSY_SHOP_NAME', DEFAULT_SHOP_NAME);
  const q = encodeURIComponent(name);
  const data = await httpsJson('GET', '/v3/application/shops?shop_name=' + q);
  const first = data && data.results && data.results[0];
  if (!first || first.shop_id == null) throw new Error('Shop not found: ' + name);
  return String(first.shop_id);
}

async function fetchActiveListings(shopId) {
  const includes = encodeURIComponent('Images');
  const paths = [
    '/v3/application/shops/' + shopId + '/listings/active?limit=100&includes=' + includes,
    '/v3/application/shops/' + shopId + '/listings?state=active&limit=100&includes=' + includes,
  ];
  let lastErr;
  for (const p of paths) {
    try {
      const data = await httpsJson('GET', p);
      const results = (data && data.results) || [];
      return results.map(normalizeListing).filter(Boolean);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('No listings');
}

function readCache() {
  try {
    const raw = fs.readFileSync(CACHE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeCache(payload) {
  const dir = path.dirname(CACHE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(payload, null, 2), 'utf8');
}

/**
 * Returns { listings, cached, fetchedAt, shopId, error?, configured }
 */
async function getShopListings(opts) {
  opts = opts || {};
  const fromCsv = readListingsFromCsvFile(getEnv('ETSY_SHOP_NAME', DEFAULT_SHOP_NAME));
  if (fromCsv) return fromCsv;

  const ttlMs = opts.ttlMs != null ? opts.ttlMs : DEFAULT_TTL_MS;
  const keyOk = apiKeyHeader();
  const tokOk = getEnv('ETSY_ACCESS_TOKEN', '');

  if (!keyOk || !tokOk) {
    const stale = readCache();
    return {
      listings: (stale && stale.listings) || [],
      cached: true,
      fetchedAt: stale && stale.fetchedAt,
      shopId: stale && stale.shopId,
      configured: false,
      error:
        'Etsy API not configured. Set ETSY_KEYSTRING, ETSY_SHARED_SECRET (recommended), and ETSY_ACCESS_TOKEN (see docs/etsy-shop.md).',
    };
  }

  const now = Date.now();
  const cached = readCache();
  if (
    cached &&
    cached.listings &&
    cached.fetchedAt &&
    now - cached.fetchedAt < ttlMs &&
    !opts.forceRefresh
  ) {
    return {
      listings: cached.listings,
      cached: true,
      fetchedAt: cached.fetchedAt,
      shopId: cached.shopId,
      configured: true,
    };
  }

  try {
    const shopId = await resolveShopId();
    const listings = await fetchActiveListings(shopId);
    const payload = {
      fetchedAt: now,
      shopId,
      listings,
    };
    writeCache(payload);
    return {
      listings,
      cached: false,
      fetchedAt: now,
      shopId,
      configured: true,
    };
  } catch (e) {
    const stale = readCache();
    if (stale && stale.listings && stale.listings.length) {
      return {
        listings: stale.listings,
        cached: true,
        fetchedAt: stale.fetchedAt,
        shopId: stale.shopId,
        configured: true,
        error: 'Etsy request failed; serving stale cache: ' + (e.message || e),
      };
    }
    return {
      listings: [],
      cached: false,
      fetchedAt: null,
      shopId: null,
      configured: true,
      error: e.message || String(e),
    };
  }
}

module.exports = { getShopListings, readCache, CACHE_PATH };
