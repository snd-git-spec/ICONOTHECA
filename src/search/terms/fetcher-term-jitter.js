'use strict';

const { expandedTermsForTheme, expandedAnchorsForTheme } = require('../../config/theme-term-pool');
const { backendFamilyForFetcher } = require('../orchestration/source-selector');

/** @type {Record<string, string[]>} */
var _recallCandidatesMemo = Object.create(null);

/** Max recall strings per theme — ultraFocus hashes into this list for every museum wave. */
var RECALL_CANDIDATES_MAX = 96;

/**
 * Museum / IIIF recall list for **ultraFocus** (and non-wide `museumRecallPick`): anchors first,
 * then **short lines** from the full merged term pool (same cap as wide-backend jitter: ≤4 words, ≤52 chars).
 * Anchor-only starved depth/variety: the big per-theme lists never reached Elasticsearch / IIIF APIs.
 */
function recallCandidatesForTheme(themeKey) {
  if (_recallCandidatesMemo[themeKey]) return _recallCandidatesMemo[themeKey];
  var seen = Object.create(null);
  var out = [];
  function pushOne(t) {
    var s = String(t || '').trim();
    if (!s) return;
    var k = s.toLowerCase();
    if (seen[k]) return;
    var words = s.split(/\s+/).filter(Boolean).length;
    if (words > 4 || s.length > 52) return;
    seen[k] = true;
    out.push(s);
  }
  var anch = expandedAnchorsForTheme(themeKey);
  // Surrealism is extremely sensitive to merged-child term pollution; keep recall candidates anchor-first only.
  // (We still get deep variety from anchors + per-fetcher hashing.)
  if (themeKey === 'surrealism_expanded' && anch && anch.length) {
    for (var ai0 = 0; ai0 < anch.length; ai0++) pushOne(anch[ai0]);
    if (!out.length) out.push(String(themeKey).replace(/_/g, ' '));
    _recallCandidatesMemo[themeKey] = out.slice(0, RECALL_CANDIDATES_MAX);
    return _recallCandidatesMemo[themeKey];
  }
  var ai;
  for (ai = 0; ai < anch.length; ai++) {
    pushOne(anch[ai]);
    if (out.length >= RECALL_CANDIDATES_MAX) break;
  }
  if (out.length < RECALL_CANDIDATES_MAX) {
    var poolTerms = expandedTermsForTheme(themeKey);
    var scored = [];
    var pi;
    for (pi = 0; pi < poolTerms.length; pi++) {
      var raw = String(poolTerms[pi] || '').trim();
      if (!raw) continue;
      var w = raw.split(/\s+/).filter(Boolean).length;
      if (w > 4 || raw.length > 52) continue;
      var kl = raw.toLowerCase();
      if (seen[kl]) continue;
      scored.push({ s: raw, words: w, len: raw.length });
    }
    scored.sort(function(a, b) {
      if (a.words !== b.words) return a.words - b.words;
      return a.len - b.len;
    });
    for (pi = 0; pi < scored.length && out.length < RECALL_CANDIDATES_MAX; pi++) {
      pushOne(scored[pi].s);
    }
  }
  if (!out.length) out.push(String(themeKey).replace(/_/g, ' '));
  _recallCandidatesMemo[themeKey] = out;
  return out;
}

/**
 * Tight museum / library APIs: vary query per fetcher (and per sampler base term) using recall list.
 * Avoids 20 parallel sources all sending the same niche merged-child phrase (slow empty grids).
 */
function museumRecallPick(themeKey, fetcherName, runSalt, base) {
  var cands = recallCandidatesForTheme(themeKey);
  if (!cands.length) return base;
  var h = fnv1a32(String(runSalt) + '\0' + fetcherName + '\0' + themeKey + '\0' + String(base || ''));
  var idx = h % cands.length;
  var pick = cands[idx];
  var baseLow = String(base || '').toLowerCase();
  if (String(pick).toLowerCase() === baseLow && cands.length > 1) {
    pick = cands[(idx + 1 + ((h >>> 12) % (cands.length - 1))) % cands.length];
  }
  return pick != null ? pick : base;
}

function fnv1a32(str) {
  var h = 2166136261;
  var s = String(str);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Per-fetcher query string so concurrent APIs are not all identical (reduces duplicate hits across museums).
 * Stable for a given (runSalt, fetcherName, baseTerm, themeKey).
 * @param {{ ultraFocus?: boolean, sectionQuick?: boolean }} [opts] — ultraFocus: all backends use anchor-hash recall.
 *   sectionQuick: wide aggregators use the same recall path (otherwise niche base passes through ~58–82% of the time → 0-hit waves).
 */
function effectiveQueryTerm(themeKey, baseTerm, fetcherName, runSalt, opts) {
  if (!themeKey || !fetcherName) return baseTerm;
  var base = baseTerm != null && baseTerm !== '' ? String(baseTerm) : '';
  if (!base) return baseTerm;
  // N=1 single-theme: Europeana / IA / Openverse / Wikimedia used to pass through the niche sampler term
  // most waves — same UI string for every source and pool 0 for half a minute.
  if (opts && opts.ultraFocus) {
    return museumRecallPick(themeKey, fetcherName, runSalt, base);
  }
  // Whole-row section: MUST run before the expandedTerms length check below — tiny/merged pools (length 0–1)
  // used to return raw bulkTermPick here, so Wikimedia/Met/DPLA literally searched “black pullet aesthetic…” etc.
  if (opts && opts.sectionQuick) {
    return museumRecallPick(themeKey, fetcherName, runSalt, base);
  }
  var pool = expandedTermsForTheme(themeKey);
  if (!pool || pool.length < 2) return baseTerm;
  var family = backendFamilyForFetcher(fetcherName);
  var wideText =
    family === 'wikimedia' ||
    family === 'openlibrary' ||
    family === 'internetarchive' ||
    family === 'europeana' ||
    family === 'openverse';

  // Museum / IIIF / single-institution APIs: stable hash pick from short recall list so concurrent
  // fetchers do not all send identical niche strings (merged child terms are often 0-hit).
  if (!wideText) {
    return museumRecallPick(themeKey, fetcherName, runSalt, base);
  }

  var h = fnv1a32(String(runSalt) + '\0' + fetcherName + '\0' + themeKey + '\0' + base);
  var varyPct = family === 'wikimedia' ? 42 : 18;
  if ((h % 100) >= varyPct) return baseTerm;
  var shortlist = pool.filter(function(term) {
    var s = String(term || '').trim();
    if (!s) return false;
    if (s.length > 48) return false;
    var words = s.split(/\s+/).length;
    return words >= 1 && words <= 4;
  });
  var picks = shortlist.length ? shortlist : pool;
  var idx = (h >>> 8) % picks.length;
  var pick = picks[idx];
  var baseLow = base.toLowerCase();
  if (String(pick).toLowerCase() === baseLow) {
    pick = picks[(idx + 1 + ((h >>> 16) % Math.max(1, picks.length - 1))) % picks.length];
  }
  return pick != null ? pick : baseTerm;
}

module.exports = { effectiveQueryTerm, fnv1a32, recallCandidatesForTheme };
