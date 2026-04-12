'use strict';

/**
 * Digital Bodleian — Data API (JSON-LD search) + IIIF helpers.
 * Search uses GET https://digital.bodleian.ox.ac.uk/search/?q=… (not /api/search).
 * @see https://digital.bodleian.ox.ac.uk/developer/data/
 * @see https://digital.bodleian.ox.ac.uk/developer/iiif/
 */

var DIGITAL_BODLEIAN_ORIGIN = 'https://digital.bodleian.ox.ac.uk';
var IIIF_ORIGIN = 'https://iiif.bodleian.ox.ac.uk';

/** Minimum long-edge request for IIIF thumbs — search JSON often embeds 256–512px presets that look soft in the grid. */
var BODLEIAN_MIN_DISPLAY_W = 1200;

var BODLEIAN_UA = 'Mozilla/5.0 (compatible; ICONOTHICA/1.0)';

/** Headers for JSON-LD search and IIIF manifest GETs. */
var BODLEIAN_JSON_HEADERS = {
  Accept: 'application/ld+json, application/json;q=0.9',
  'User-Agent': BODLEIAN_UA,
};

/**
 * Combine a free-text term with optional Lucene extras (e.g. collection filters).
 * @param {{ term: string, luceneExtras?: string }} opts
 * @returns {string}
 */
function buildQuery(opts) {
  var term = String(opts && opts.term != null ? opts.term : '').replace(/\s+/g, ' ').trim();
  var extra = opts && opts.luceneExtras != null ? String(opts.luceneExtras).trim() : '';
  if (!term && !extra) return '';
  if (!extra) return term;
  if (!term) return extra;
  return term + ' AND ' + extra;
}

/**
 * @param {{ q: string, collectionSlug?: string, page?: number }} opts
 * @returns {string} absolute search URL
 */
function buildDigitalBodleianSearchUrl(opts) {
  var q = String(opts && opts.q != null ? opts.q : '').trim();
  var page = opts && opts.page != null ? parseInt(String(opts.page), 10) : 1;
  if (isNaN(page) || page < 1) page = 1;
  var coll = opts && opts.collectionSlug ? String(opts.collectionSlug).trim() : '';
  var path = coll
    ? '/collections/' + encodeURIComponent(coll) + '/search/'
    : '/search/';
  var u = new URL(path, DIGITAL_BODLEIAN_ORIGIN);
  u.searchParams.set('q', q);
  if (page > 1) u.searchParams.set('page', String(page));
  return u.toString();
}

/**
 * @param {object} doc - parsed JSON-LD search response
 * @returns {{ members: object[], totalItems?: number, nextPageUrl?: string }}
 */
function parseSearchJsonLd(doc) {
  if (!doc || typeof doc !== 'object') return { members: [] };
  var members = doc.member;
  if (!Array.isArray(members)) members = [];
  var totalItems = typeof doc.totalItems === 'number' ? doc.totalItems : undefined;
  var nextPageUrl = '';
  if (doc.view && typeof doc.view === 'object' && doc.view.next) {
    nextPageUrl = String(doc.view.next);
  }
  return { members: members, totalItems: totalItems, nextPageUrl: nextPageUrl };
}

function stripHtml(s) {
  if (s == null || s === '') return '';
  return String(s)
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstDisplayField(obj, key) {
  if (!obj || typeof obj !== 'object') return '';
  var v = obj[key];
  if (Array.isArray(v) && v.length) return stripHtml(v[0]);
  if (typeof v === 'string') return stripHtml(v);
  return '';
}

/**
 * IIIF Image API 2.x thumbnail: full width, proportional height.
 * @param {string} imageServiceBase - e.g. https://iiif…/iiif/image/{uuid}
 * @param {number} [width] - default 512
 * @returns {string}
 */
function buildIiifThumbnailUrl(imageServiceBase, width) {
  var base = String(imageServiceBase || '').replace(/\/$/, '');
  if (!base) return '';
  var w = typeof width === 'number' && width > 0 ? width : BODLEIAN_MIN_DISPLAY_W;
  return base + '/full/' + w + ',/0/default.jpg';
}

/**
 * Raise undersized IIIF Image API size segments (embedded search thumbs are often 256–512px).
 * @param {string} url
 * @param {number} minW
 * @returns {string}
 */
function upgradeIiifImageApiUrl(url, minW) {
  var s = String(url || '');
  if (!s || !minW || minW < 64) return s;
  if (s.indexOf('/full/') === -1) return s;
  var out = s;
  out = out.replace(/\/full\/(?:max|full)\//gi, '/full/' + minW + ',/');
  out = out.replace(/\/full\/(\d{1,4}),\s*\//g, function(m, digits) {
    var n = parseInt(digits, 10);
    return n >= minW ? m : '/full/' + minW + ',/';
  });
  out = out.replace(/\/full\/(\d{1,4}),(\d{1,4})\//g, function(m, a, b) {
    var na = parseInt(a, 10);
    var nb = parseInt(b, 10);
    if (na >= minW || nb >= minW) return m;
    return '/full/' + minW + ',/';
  });
  return out;
}

/**
 * Prefer IIIF Image service (full request at BODLEIAN_MIN_DISPLAY_W) over baked-in tiny CDN URLs.
 * @param {object} member - one search `member` object
 * @returns {string}
 */
function pickThumbnailUrl(member) {
  if (!member || typeof member !== 'object') return '';
  var thumbs = member.thumbnail;
  if (!Array.isArray(thumbs) || !thumbs.length) return '';
  var t0 = thumbs[0];
  if (!t0) return '';
  var minW = BODLEIAN_MIN_DISPLAY_W;
  if (typeof t0 === 'object' && Array.isArray(t0.service) && t0.service.length) {
    var svc = t0.service[0];
    if (svc && svc.id) return buildIiifThumbnailUrl(String(svc.id).replace(/\/$/, ''), minW);
  }
  if (typeof t0 === 'object' && t0.id) return upgradeIiifImageApiUrl(String(t0.id), minW);
  if (typeof t0 === 'string') return upgradeIiifImageApiUrl(t0, minW);
  return '';
}

/** info.json for a IIIF Image service base. */
function buildIiifInfoJsonUrl(imageServiceBase) {
  var base = String(imageServiceBase || '').replace(/\/$/, '');
  if (!base) return '';
  return base + '/info.json';
}

/**
 * Manifest URL from search hit, or from a bare UUID.
 * @param {string} manifestIdOrUrl - full manifest URL or UUID
 * @returns {string}
 */
function resolveManifestUrl(manifestIdOrUrl) {
  var s = String(manifestIdOrUrl || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return IIIF_ORIGIN + '/iiif/manifest/' + encodeURIComponent(s) + '.json';
}

/**
 * @param {object} member
 * @returns {{ label: string, htmlUrl: string, thumbnailUrl: string, manifestUrl: string, shelfmark: string, date: string, description: string }}
 */
function normalizeSearchHit(member) {
  var df = member.displayFields || {};
  var title = firstDisplayField(df, 'title') || stripHtml(member.shelfmark) || 'Untitled';
  var htmlUrl = String(member.id || '').replace(/\/$/, '');
  var manifestUrl = '';
  if (member.manifest && member.manifest.id) manifestUrl = String(member.manifest.id);
  var thumb = pickThumbnailUrl(member);
  thumb = thumb ? upgradeIiifImageApiUrl(thumb, BODLEIAN_MIN_DISPLAY_W) : '';
  var shelfmark = String(member.shelfmark || firstDisplayField(df, 'shelfmark') || '').trim();
  var date = firstDisplayField(df, 'dateStatement');
  var descParts = [];
  if (shelfmark) descParts.push(shelfmark);
  var sn = df.snippet;
  if (Array.isArray(sn) && sn.length) {
    descParts.push(stripHtml(sn[0]));
  }
  var description = descParts.join(' — ').slice(0, 400);
  return {
    label: title,
    htmlUrl: htmlUrl,
    thumbnailUrl: thumb,
    manifestUrl: manifestUrl,
    shelfmark: shelfmark,
    date: date,
    description: description,
    raw: member,
  };
}

/**
 * Fetch IIIF Presentation manifest JSON (caller supplies fetchWithTimeout from sources layer).
 * @param {function(url, ms, headers): Promise<Response>} fetchWithTimeout
 * @param {string} manifestUrl
 * @param {number} httpMs
 * @returns {Promise<object|null>}
 */
async function fetchManifestJson(fetchWithTimeout, manifestUrl, httpMs) {
  if (!manifestUrl || !fetchWithTimeout) return null;
  try {
    var r = await fetchWithTimeout(manifestUrl, httpMs, BODLEIAN_JSON_HEADERS);
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  }
}

/**
 * Run search; returns parsed members (network via injected fetch).
 * @param {function} fetchWithTimeout
 * @param {number} httpMs
 * @param {{ q: string, collectionSlug?: string, page?: number }} opts
 */
async function fetchSearchPage(fetchWithTimeout, httpMs, opts) {
  var url = buildDigitalBodleianSearchUrl(opts);
  var r = await fetchWithTimeout(url, httpMs, BODLEIAN_JSON_HEADERS);
  if (!r.ok) return { members: [], status: r.status };
  var json = await r.json();
  var parsed = parseSearchJsonLd(json);
  return { members: parsed.members, totalItems: parsed.totalItems, nextPageUrl: parsed.nextPageUrl, status: r.status };
}

module.exports = {
  DIGITAL_BODLEIAN_ORIGIN,
  IIIF_ORIGIN,
  BODLEIAN_JSON_HEADERS,
  BODLEIAN_UA,
  buildQuery,
  buildDigitalBodleianSearchUrl,
  parseSearchJsonLd,
  stripHtml,
  pickThumbnailUrl,
  BODLEIAN_MIN_DISPLAY_W,
  upgradeIiifImageApiUrl,
  buildIiifThumbnailUrl,
  buildIiifInfoJsonUrl,
  resolveManifestUrl,
  normalizeSearchHit,
  fetchManifestJson,
  fetchSearchPage,
};
