'use strict';

/**
 * Session-scoped systematic term picking for Mosaic (reuses Discover TermSampler).
 */
const { TermSampler } = require('./search/terms/sampler');
const { THEMES } = require('./config/themes');
const THEME_KEYS = Object.keys(THEMES);

var MOSAIC_SAMPLER_SESSIONS = Object.create(null);
var MOSAIC_SAMPLER_TTL_MS = 30 * 60 * 1000;

function mosaicSamplerShuffle(arr) {
  if (!arr || arr.length < 2) return arr;
  var i;
  var j;
  var t;
  for (i = arr.length - 1; i > 0; i--) {
    j = Math.floor(Math.random() * (i + 1));
    t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

function samplerSessionKey(themeSessionId) {
  var sid = themeSessionId != null ? String(themeSessionId).trim().slice(0, 128) : '';
  return sid || '__mosaic_global__';
}

function getSamplerRecord(themeSessionId) {
  var key = samplerSessionKey(themeSessionId);
  var rec = MOSAIC_SAMPLER_SESSIONS[key];
  var now = Date.now();
  if (!rec || now - rec.touchedAt > MOSAIC_SAMPLER_TTL_MS) {
    rec = {
      sampler: new TermSampler({ shuffle: mosaicSamplerShuffle, keys: THEME_KEYS.slice() }),
      touchedAt: now,
      themesInited: Object.create(null),
    };
    MOSAIC_SAMPLER_SESSIONS[key] = rec;
  }
  rec.touchedAt = now;
  return rec;
}

function ensureThemeSystematic(rec, themeKey) {
  var tk = String(themeKey || '').trim();
  if (!tk || rec.themesInited[tk]) return;
  rec.sampler.initBulkSystematicTerms([tk]);
  rec.sampler.randomizeBulkCursors();
  rec.themesInited[tk] = true;
}

/**
 * Stratified pick: one random term from segment `segmentIdx` of `segmentCount` equal slices.
 */
function pickStratifiedFromList(list, segmentIdx, segmentCount, usedLower, opts) {
  opts = opts || {};
  if (!list || !list.length) return null;
  var len = list.length;
  var segCount = Math.max(1, segmentCount | 0);
  var segIdx = Math.max(0, segmentIdx | 0) % segCount;
  var segSize = Math.max(1, Math.ceil(len / segCount));
  var segStart = segIdx * segSize;
  if (segStart >= len) segStart = segStart % len;
  var segEnd = Math.min(len, segStart + segSize);
  var tries = 0;
  var q;
  var low;
  while (tries < 24) {
    tries++;
    var pick = segStart + (tries === 1 ? 0 : Math.floor(Math.random() * (segEnd - segStart)));
    if (pick >= segEnd) pick = segStart + Math.floor(Math.random() * Math.max(1, segEnd - segStart));
    q = String(list[pick] || '').trim();
    if (!q) continue;
    if (opts.visualOnly && opts.termLooksDocumentary && opts.termLooksDocumentary(q)) continue;
    if (opts.visualOnly && opts.termLooksMapHeavy && opts.termLooksMapHeavy(q)) continue;
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  return null;
}

/**
 * Systematic term for mosaic wave slot (Discover-style walk + small jitter).
 */
function mosaicTermSamplerPick(themeSessionId, themeKey, usedLower, opts) {
  opts = opts || {};
  var visualOnly = !!opts.visualOnly;
  var pool = opts.pool;
  if (pool && pool.length && opts.segmentCount != null && opts.segmentCount > 1) {
    var strat = pickStratifiedFromList(pool, opts.segmentIdx | 0, opts.segmentCount | 0, usedLower, opts);
    if (strat) return strat;
  }
  var rec = getSamplerRecord(themeSessionId);
  ensureThemeSystematic(rec, themeKey);
  var tries = 0;
  var q;
  var low;
  while (tries < 36) {
    tries++;
    q = rec.sampler.bulkTermPick(themeKey, tries, opts.segmentIdx | 0);
    q = String(q || '').trim();
    if (!q) continue;
    if (visualOnly && opts.termLooksDocumentary && opts.termLooksDocumentary(q)) continue;
    if (visualOnly && opts.termLooksMapHeavy && opts.termLooksMapHeavy(q)) continue;
    if (q.length > 118) q = q.slice(0, 115) + '…';
    low = q.toLowerCase();
    if (usedLower[low]) continue;
    usedLower[low] = true;
    return q;
  }
  return null;
}

function mosaicTermSamplerClearSession(themeSessionId) {
  var key = samplerSessionKey(themeSessionId);
  delete MOSAIC_SAMPLER_SESSIONS[key];
}

module.exports = {
  mosaicTermSamplerPick,
  mosaicTermSamplerClearSession,
  pickStratifiedFromList,
  MOSAIC_SAMPLER_TTL_MS,
};
