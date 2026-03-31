'use strict';

const { recordBucketEarly } = require('../relevance/noise-guard-stats');
const { THEMES } = require('../../config/themes');
const { cleanUrl, imageUrlFingerprint } = require('../../sources');
const { recordSourceMatchesFetcher } = require('../orchestration/source-selector');
const {
  BAD_TITLE_RE,
  BAD_TITLE_START_RE,
  BAD_CLASS_RE,
  BAD_MEDIUM_RE,
  BAD_URL_RE,
  ANATOMY_RE,
  isRelevant,
  universalWeakMetadataReject,
  skipRelGlossaryBridgeRescue,
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
  hermeticNoiseReject,
  calimaNoiseReject,
  ancientEgyptNoiseReject,
  ancientGreekNoiseReject,
  gnosticMysteryNoiseReject,
  persianZoroastrianNoiseReject,
  slavicPreChristianNoiseReject,
  norseMythologyNoiseReject,
} = require('../relevance');

/**
 * Astrology-only supplement: proper-name / niche sampler terms often miss MUST_MATCH and anchors
 * (e.g. “William Lilly”). Universal bridge uses config vocabulary; this catches those gaps.
 */
var ASTRO_SKIP_REL_QUERY_RE = /\b(astrolog|zodiac|horoscope|planisphere|astrolab|uranomet|genitur|firmament|nakshatr|melothes|tibetan|horary|electional|lilly|stipple|ritual\s+implement)\b/i;
var ASTRO_SKIP_REL_BLOB_RE = /\b(astrolog|zodiac|horoscope|planisphere|astrolab|uranomet|genitur|firmament|nakshatr|melothes|chart|diagram|atlas|manuscript|globe|celestial|constellation|calendar|wheel|thangka|folio|plate|engrav|woodcut|stipple|lunar|solar|ephemer|tetrabiblos|almagest)\b/i;

function astrologySkipRelStemRescue(themeKey, term, combPlain) {
  if (themeKey !== 'astrology') return false;
  var tq = String(term || '').trim().toLowerCase();
  if (tq.length < 6) return false;
  var textBlob = String(combPlain || '').toLowerCase();
  if (!ASTRO_SKIP_REL_QUERY_RE.test(tq) || !ASTRO_SKIP_REL_BLOB_RE.test(textBlob)) return false;
  if (universalWeakMetadataReject(combPlain, themeKey)) return false;
  return true;
}

function normalizedSeriesWorkTitle(title) {
  var t = String(title || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (t.length < 12) return '';
  var hasLeafMarker =
    /\b(folio|f\.|ff\.|page|p\.|plate|pl\.|leaf|recto|verso)\b/i.test(t) ||
    /\(\s*(recto|verso)\s*\)/i.test(t);
  if (!hasLeafMarker) return '';

  t = t
    .replace(/\b(text|image|miniature|initial|detail)\s*,\s*/g, '')
    .replace(/\b(folio|f\.|ff\.|page|p\.|plate|pl\.|leaf)\s*[\d.ivxlc-]+(?:\s*[\(\[]?\s*(recto|verso|r|v)\s*[\)\]]?)?/gi, ' ')
    .replace(/\b[\d.ivxlc]+\s*(recto|verso|r|v)\b/gi, ' ')
    .replace(/\(\s*(recto|verso)\s*\)/gi, ' ')
    .replace(/^[,\s;:.-]+|[,\s;:.-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  t = t
    .replace(/^from\s+/i, '')
    .replace(/^of\s+/i, '')
    .trim();

  if (t.length < 12) return '';
  if (!/\b(book|manuscript|gospel|psalter|commentar|hours|codex|missal|breviary|volume|leaf|folio)\b/i.test(t)) return '';
  return t;
}

/**
 * Multi-archive relevance only (BAD_* / anatomy already applied in _passesCommonFilters).
 */
function passesMultiArchiveRelevance(w, themeKey, term, skipRelevance, bulkRecallMode) {
  if (!themeKey) return true;

  if (!skipRelevance) {
    if (term) w._searchTerm = term;
    return isRelevant(w, themeKey);
  }

  if (bulkRecallMode) {
    if (term) w._searchTerm = term;
    return true;
  }

  var combPlain = rowCombinedText(w);
  var textBlob = combPlain.toLowerCase();
  if (term) w._searchTerm = term;
  var tq = String(term || '').trim().toLowerCase();
  if (tq.length >= 3) {
    var tokens = tq.split(/[\s,;\-]+/).filter(function(p) { return p.length >= 4; });
    for (var ti = 0; ti < tokens.length; ti++) {
      if (textBlob.indexOf(tokens[ti]) !== -1) {
        // Grimoires is especially vulnerable to broad occult token matches during skipRelevance.
        // Defer to stricter bridge/isRelevant checks instead of accepting on a plain token hit.
        if (themeKey === 'grimoires') break;
        return true;
      }
    }
  }
  if (skipRelGlossaryBridgeRescue(themeKey, term, textBlob, combPlain)) return true;
  if (astrologySkipRelStemRescue(themeKey, term, combPlain)) return true;
  return isRelevant(w, themeKey);
}

function rowCombinedText(w) {
  return ((w.title || '') + ' ' + (w.description || '') + ' ' + (w.artist || '') + ' ' + (w.medium || '')).replace(/<[^>]*>/g, '');
}

/**
 * Per-search (or per-pool) URL dedup for cross-theme suppression.
 */
class GlobalUrlDedup {
  constructor(maxSize) {
    this._set = new Set();
    this._max = maxSize == null ? 3000 : maxSize;
  }

  /** @returns {boolean} true if this URL was already seen (reject row) */
  isDuplicate(urlKey) {
    if (this._set.has(urlKey)) return true;
    this._set.add(urlKey);
    if (this._set.size > this._max) this._set.clear();
    return false;
  }
}

/**
 * Owns buckets{}, seen{}, global URL dedup, pool reject stats, and assembly-cache dirty flag.
 *
 * seen{} key prefixes (documented):
 *   _m_ / _a_     — Met / AIC counts per theme (never cleared)
 *   _c_           — per-source/theme cap (single-archive); cleared by clearSourceCaps()
 *   _cap_         — Kircher / Fludd repetition caps; cleared with clearSourceCaps()
 *   ar::          — artist cap (single-archive); cleared by clearArtistCaps()
 *   eu~title::    — Europeana normalized title dedup (multi-archive)
 *   wc~title::    — Wellcome normalized title dedup (multi-archive)
 *   iaid::        — Internet Archive item id dedup
 *   (else)        — URL fingerprint keys for pool dedup
 *
 * @param {object} opts
 * @param {boolean} opts.singleArchive
 * @param {object|null} opts.primaryFetcher
 * @param {boolean} opts.perThemeBulkPoolDedup
 * @param {boolean} opts.skipGlobalUrlDedup
 * @param {number} opts.count
 * @param {boolean} opts.microFocus
 * @param {boolean} opts.fewThemes
 * @param {number} opts.bucketCapPerSource
 * @param {boolean} opts.bulkRecallMode
 * @param {Set<string>} opts.historicalThemes
 * @param {function(): { relaxMultiFill: boolean, desperateMode: boolean }} opts.getRelaxFlags
 * @param {Set<string>|null} opts.recentUrlKeys fingerprints from prior client session searches
 */
class BucketPool {
  constructor(opts) {
    this._singleArchive = !!opts.singleArchive;
    this._primaryFetcher = opts.primaryFetcher || null;
    this._perThemeBulkPoolDedup = !!opts.perThemeBulkPoolDedup;
    this._skipGlobalUrlDedup = !!opts.skipGlobalUrlDedup;
    this._count = opts.count;
    this._microFocus = !!opts.microFocus;
    this._fewThemes = !!opts.fewThemes;
    this._bucketCapPerSource = opts.bucketCapPerSource;
    this._bulkRecallMode = !!opts.bulkRecallMode;
    this._historicalThemes = opts.historicalThemes;
    this._getRelaxFlags = opts.getRelaxFlags;
    this._recentUrlKeys = opts.recentUrlKeys && opts.recentUrlKeys.size ? opts.recentUrlKeys : null;

    this._buckets = {};
    this._seen = {};
    this._globalUrlDedup = new GlobalUrlDedup(3000);
    this.poolStats = {
      duplicateRejectUrl: 0,
      duplicateRejectGlobal: 0,
      duplicateRejectIaDedup: 0,
      duplicateRejectEuroTitle: 0,
      duplicateRejectRecentSession: 0,
      duplicateRejectWellcomeTitle: 0,
      duplicateRejectSeriesTitle: 0,
    };
    this._assemblyCacheDirty = true;
  }

  get buckets() {
    return this._buckets;
  }

  get seen() {
    return this._seen;
  }

  _globalShownCheck(urlKey) {
    return this._globalUrlDedup.isDuplicate(urlKey);
  }

  markAssemblyCacheDirty() {
    this._assemblyCacheDirty = true;
  }

  clearAssemblyCacheDirty() {
    this._assemblyCacheDirty = false;
  }

  isAssemblyCacheDirty() {
    return this._assemblyCacheDirty;
  }

  /**
   * Clears per-source/theme caps and repetition caps (_cap_*), e.g. when starting a saturation wave.
   */
  clearSourceCaps() {
    var seen = this._seen;
    Object.keys(seen).forEach(function(k) {
      if (k[0] === '_' && k[1] === 'c') delete seen[k];
      if (k.slice(0, 5) === '_cap_') delete seen[k];
    });
  }

  clearArtistCaps() {
    var seen = this._seen;
    Object.keys(seen).forEach(function(k) {
      if (k.slice(0, 4) === 'ar::') delete seen[k];
    });
  }

  totalBuckets() {
    return Object.values(this._buckets).reduce(function(t, a) {
      return t + a.length;
    }, 0);
  }

  themeCount(themeKey) {
    return Object.values(this._buckets).reduce(function(s, a) {
      return s + a.filter(function(r) {
        return r._theme === themeKey;
      }).length;
    }, 0);
  }

  /**
   * Shared gates for every row (single- and multi-archive). Runs before relevance shortcuts.
   * Date fence: keep desperateMode / relaxMultiFill exemption (modern material allowed when filling).
   */
  _passesCommonFilters(w, themeKey, rf) {
    var seen = this._seen;

    if (!this._bulkRecallMode && !rf.desperateMode && !rf.relaxMultiFill) {
      var dateStr = String(w.date || '').trim();
      if (/^20[1-9][0-9]$/.test(dateStr)) return false;
      if (this._historicalThemes.has(themeKey)) {
        var ym = dateStr.match(/(\d{4})/);
        if (ym && parseInt(ym[1], 10) > 1950) return false;
      }
    }

    var titleLow = (w.title || '').toLowerCase();
    if (BAD_TITLE_RE.test(titleLow)) return false;
    if (BAD_TITLE_START_RE.test(titleLow)) return false;

    var descLow = (w.description || '').toLowerCase();
    var mediumLow = ((w.medium || '') + ' ' + descLow).toLowerCase();
    if (ANATOMY_RE.test(titleLow + ' ' + descLow) && themeKey !== 'anatomy' && themeKey !== 'zoological') return false;
    if (BAD_CLASS_RE.test(descLow)) return false;
    if (BAD_MEDIUM_RE.test(mediumLow)) return false;

    if (themeKey === 'cosmological_diagrams') {
      var cosmoBad = /\bamulet\b|\bscarab\b|\bfigurine\b|\bstatuette\b|\bjewelry\b|\bornament\b|\bpendant\b|\bbrooch\b|\bring\b|\bvase\b|\bjar\b|\bvessel\b|\btile\b/i;
      if (cosmoBad.test(titleLow) || cosmoBad.test(mediumLow)) return false;
    }
    if (themeKey === 'byzantine' || themeKey === 'medieval') {
      var classicMythRE = /\bperseus\b|\bhercules\b|\beracles\b|\borpheus\b|\bapollo\b|\bvenus\b|\bbacchus\b|\bachilles\b|\bmedusa\b|\btheseus\b|\bjason\b|\boldysseus\b/i;
      if (classicMythRE.test(titleLow) && !/byzantine|orthodox|icon|mosaic|saint|sacred|holy/i.test(titleLow + ' ' + descLow)) return false;
    }
    if (themeKey === 'bactrian') {
      var bactOk = /bactri|gandhara|gandharan|kushan|oxus|ai.khanoum|tillya|sogdian|central.asia|silk.road|greek.bactrian|greco.bactrian/i;
      if (!bactOk.test(titleLow + ' ' + descLow)) return false;
    }
    if (themeKey === 'emblem') {
      var emblemBadRE = /automobil|auto club|adac|fahrt|wappen.*foto|photo.*wappen|uniform.*abzeichen|abzeichen|schloss.*emblem|emblem.*schloss|burg.*emblem|kulturpalast|stadtarchiv.*emblem|photo.*badge|badge.*photo/i;
      if (emblemBadRE.test(titleLow + ' ' + descLow)) return false;
    }
    if (themeKey === 'calima') {
      var calimaTxt = titleLow + ' ' + descLow + ' ' + ((w.medium || '') + '').toLowerCase();
      if (calimaNoiseReject(calimaTxt)) return false;
    }

    var comb = rowCombinedText(w);
    if (themeKey === 'astrology' && astrologyNoiseReject(comb)) {
      recordBucketEarly('astrology', 'astrologyNoiseReject');
      return false;
    }
    if (themeKey === 'church_of_satan' && churchOfSatanNoiseReject(comb)) {
      recordBucketEarly('church_of_satan', 'churchOfSatanNoiseReject');
      return false;
    }
    if (themeKey === 'freemasonry' && freemasonryNoiseReject(comb)) {
      recordBucketEarly('freemasonry', 'freemasonryNoiseReject');
      return false;
    }
    if (themeKey === 'witchcraft' && witchcraftNoiseReject(comb)) {
      recordBucketEarly('witchcraft', 'witchcraftNoiseReject');
      return false;
    }
    if (themeKey === 'hermetic' && hermeticNoiseReject(comb)) {
      recordBucketEarly('hermetic', 'hermeticNoiseReject');
      return false;
    }
    if (themeKey === 'ancient_egypt' && ancientEgyptNoiseReject(comb)) {
      recordBucketEarly('ancient_egypt', 'ancientEgyptNoiseReject');
      return false;
    }
    if (themeKey === 'ancient_greek' && ancientGreekNoiseReject(comb)) {
      recordBucketEarly('ancient_greek', 'ancientGreekNoiseReject');
      return false;
    }
    if (themeKey === 'gnostic' && gnosticMysteryNoiseReject(comb)) {
      recordBucketEarly('gnostic', 'gnosticMysteryNoiseReject');
      return false;
    }
    if ((themeKey === 'norse_mythology' || themeKey === 'norse') && norseMythologyNoiseReject(comb)) {
      recordBucketEarly(themeKey, 'norseMythologyNoiseReject');
      return false;
    }
    if (themeKey === 'persian' && persianZoroastrianNoiseReject(comb)) {
      recordBucketEarly('persian', 'persianZoroastrianNoiseReject');
      return false;
    }
    if ((themeKey === 'slavic' || themeKey === 'slavic_mythology') && slavicPreChristianNoiseReject(comb)) {
      recordBucketEarly(themeKey, 'slavicPreChristianNoiseReject');
      return false;
    }

    if (!(rf.relaxMultiFill || this._bulkRecallMode || rf.desperateMode)) {
      var combKir = comb.toLowerCase();
      if (/\bkircher\b/i.test(combKir)) {
        var fkKir = '_cap_kircher_mention';
        var maxKir = this._microFocus ? 5 : (this._fewThemes ? 9 : 14);
        if ((seen[fkKir] || 0) >= maxKir) return false;
        seen[fkKir] = (seen[fkKir] || 0) + 1;
      }
      if (themeKey === 'hermetic') {
        var combFl = comb.toLowerCase();
        if (/\bfludd\b|utriusque\s+cosmi/i.test(combFl)) {
          var fkH = '_cap_hermetic_fludd';
          var maxFl = this._microFocus ? 2 : 3;
          if ((seen[fkH] || 0) >= maxFl) return false;
          seen[fkH] = (seen[fkH] || 0) + 1;
        }
      }
    }

    return true;
  }

  add(w, themeKey, term, skipRelevance) {
    var buckets = this._buckets;
    var seen = this._seen;
    var poolStats = this.poolStats;

    if (!w || !w.source) return;
    if (this._singleArchive && this._primaryFetcher && !recordSourceMatchesFetcher(this._primaryFetcher, w.source)) return;

    var rf = this._getRelaxFlags();

    if (!this._singleArchive) {
      var imgUrl = (w.downloadUrl || w.thumbnailUrl || '').trim();
      if (!imgUrl) return;

      if (!this._passesCommonFilters(w, themeKey, rf)) return;

      // Europeana: many distinct image URLs share one catalog title (e.g. every folio of the Kephalaia).
      if (/^Europeana/i.test(String(w.source || ''))) {
        var _et = String(w.title || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (_et.length >= 6) {
          _et = _et.replace(/\b(p\.?\s*\d+|folio\s*[\d.ivxlc]+|plate\s*\d+|f\.?\s*\d+)\s*$/i, '').trim();
          if (_et.length >= 6) {
            var _ekey = 'eu~title::' + (themeKey || '') + '::' + _et.slice(0, 140);
            if (seen[_ekey]) {
              poolStats.duplicateRejectEuroTitle++;
              return;
            }
            seen[_ekey] = true;
          }
        }
      }

      // Wellcome: series of plates sharing a work title, distinct URLs.
      if (/^Wellcome/i.test(String(w.source || ''))) {
        var _wt = String(w.title || '').replace(/\s*\(?[Nn][Oo]\.?\s*\d+\)?\s*$/, '').trim().toLowerCase();
        if (_wt.length >= 8) {
          var _wkey = 'wc~title::' + (themeKey || '') + '::' + _wt.slice(0, 120);
          if (seen[_wkey]) {
            poolStats.duplicateRejectWellcomeTitle++;
            return;
          }
          seen[_wkey] = true;
        }
      }

      // Manuscript/print series across museums: many URLs differ only by folio/page while the underlying work
      // is the same bound volume. Collapse obvious folio/page variants before they flood the pool.
      var _st = normalizedSeriesWorkTitle(w.title || '');
      if (_st) {
        var _skey = 'series~title::' + (themeKey || '') + '::' + _st.slice(0, 160);
        if (seen[_skey]) {
          poolStats.duplicateRejectSeriesTitle = (poolStats.duplicateRejectSeriesTitle || 0) + 1;
          return;
        }
        seen[_skey] = true;
      }

      if (!passesMultiArchiveRelevance(w, themeKey, term, skipRelevance, this._bulkRecallMode)) return;

      var dlFast = cleanUrl(imgUrl).toLowerCase();
      if (BAD_URL_RE.test(dlFast)) return;

      var urlKeyFast = imageUrlFingerprint(imgUrl);
      var iaM = dlFast.split('?')[0].match(/archive\.org\/download\/([^/?#]+)\//i);
      var iaDed = iaM ? ('iaid::' + iaM[1].toLowerCase()) : '';
      var urlPoolKey = this._perThemeBulkPoolDedup ? (themeKey + '::' + urlKeyFast) : urlKeyFast;
      var iaPoolKey = this._perThemeBulkPoolDedup && iaDed ? (themeKey + '::' + iaDed) : iaDed;
      if (iaDed) {
        if (seen[iaPoolKey]) {
          poolStats.duplicateRejectIaDedup++;
          return;
        }
      }
      if (seen[urlPoolKey]) {
        poolStats.duplicateRejectUrl++;
        return;
      }
      if (this._recentUrlKeys && urlKeyFast && this._recentUrlKeys.has(urlKeyFast)) {
        poolStats.duplicateRejectRecentSession++;
        return;
      }
      if (!this._skipGlobalUrlDedup && this._globalShownCheck(urlKeyFast)) {
        poolStats.duplicateRejectGlobal++;
        return;
      }
      seen[urlPoolKey] = true;
      if (iaDed) seen[iaPoolKey] = true;
      // Multi-archive: track Met/AIC counts for diagnostics only — no per-source cap here (spread across many APIs).
      if (w.source === 'Metropolitan Museum') seen['_m_' + themeKey] = (seen['_m_' + themeKey] || 0) + 1;
      if (w.source === 'Art Institute of Chicago') seen['_a_' + themeKey] = (seen['_a_' + themeKey] || 0) + 1;
      if (!buckets[w.source]) buckets[w.source] = [];
      w.downloadUrl = imgUrl;
      w._theme = themeKey;
      w._themeLabel = THEMES[themeKey] ? THEMES[themeKey].label : themeKey;
      if (term) w._searchTerm = term;
      buckets[w.source].push(w);
      this._assemblyCacheDirty = true;
      return;
    }

    if (!w.downloadUrl) return;

    if (!this._passesCommonFilters(w, themeKey, rf)) return;

    var relaxMultiFill = rf.relaxMultiFill;
    var desperateMode = rf.desperateMode;

    if (!skipRelevance && themeKey && !isRelevant(w, themeKey)) return;

    if (!(relaxMultiFill || this._bulkRecallMode || desperateMode)) {
      var metAicCap = this._microFocus ? Math.max(24, Math.min(60, this._count + 8))
        : this._fewThemes ? Math.max(8, Math.min(18, Math.ceil(this._count / 2)))
          : Math.min(120, Math.max(24, Math.ceil(this._count * 1.25)));
      if (w.source === 'Metropolitan Museum' && (seen['_m_' + themeKey] || 0) >= metAicCap) return;
      if (w.source === 'Art Institute of Chicago' && (seen['_a_' + themeKey] || 0) >= metAicCap) return;
    }

    var dlUrl = cleanUrl(w.downloadUrl || '').toLowerCase();
    if (BAD_URL_RE.test(dlUrl)) return;
    var urlKey = imageUrlFingerprint(w.downloadUrl);
    var iaIdM = urlKey.match(/archive\.org\/download\/([^/?#]+)\//i);
    var iaDedup;
    if (iaIdM) {
      iaDedup = 'iaid::' + iaIdM[1].toLowerCase();
      if (seen[iaDedup]) return;
    }
    if (seen[urlKey]) return;
    if (this._recentUrlKeys && urlKey && this._recentUrlKeys.has(urlKey)) {
      poolStats.duplicateRejectRecentSession++;
      return;
    }
    if (!this._skipGlobalUrlDedup && this._globalShownCheck(urlKey)) return;
    seen[urlKey] = true;
    if (iaIdM) seen[iaDedup] = true;

    if (!(relaxMultiFill || this._bulkRecallMode || desperateMode) && !this._microFocus && w.artist && w.artist !== 'Unknown') {
      var ak = 'ar::' + (w.source || '').slice(0, 12) + '::' + (w.artist || '').slice(0, 40) + '::' + (themeKey || '');
      var artistCap = Math.max(3, Math.ceil(this._count / 8));
      if ((seen[ak] || 0) >= artistCap) return;
      seen[ak] = (seen[ak] || 0) + 1;
    }

    var stk = (w.source || '') + '::' + (themeKey || '');
    if (!(relaxMultiFill || this._bulkRecallMode || desperateMode)) {
      if ((seen['_c_' + stk] || 0) >= this._bucketCapPerSource) return;
      seen['_c_' + stk] = (seen['_c_' + stk] || 0) + 1;
    }

    if (w.source === 'Metropolitan Museum') seen['_m_' + themeKey] = (seen['_m_' + themeKey] || 0) + 1;
    if (w.source === 'Art Institute of Chicago') seen['_a_' + themeKey] = (seen['_a_' + themeKey] || 0) + 1;

    if (!buckets[w.source]) buckets[w.source] = [];
    w._theme = themeKey;
    w._themeLabel = THEMES[themeKey] ? THEMES[themeKey].label : themeKey;
    if (term) w._searchTerm = term;
    buckets[w.source].push(w);
    this._assemblyCacheDirty = true;
  }
}

module.exports = { GlobalUrlDedup, BucketPool, normalizedSeriesWorkTitle };
