'use strict';

const { expandedAnchorsForTheme, expandedTermsForTheme } = require('../../config/theme-term-pool');
const { THEMES } = require('../../config/themes');

/** Share of picks that sample the expanded pool randomly (jitter) vs systematic shuffled walk. */
var JITTER_PCT_BULK_TERM = 6;
var JITTER_PCT_BULK_FILL = 7;
var JITTER_PCT_RANDTERM = 12;

/** Phrases from bulk term-fill scripts that almost never retrieve usable rows (0-hit waves, long runtimes). */
function isWeakTemplateTerm(t) {
  return /\bgem engraving\b/i.test(String(t || ''));
}

/**
 * Anchors + non-anchor expanded terms: for each word-count bucket, emit all anchors (shuffled) then ext (shuffled).
 * So 1-word anchor "astrology" is tried before 4-word extension lines.
 */
function orderAnchorsThenExtByWordCount(anch, extOnly, shuffleFn) {
  var buckets = {};
  var maxW = 0;
  function touch(w) {
    if (w > maxW) maxW = w;
    if (!buckets[w]) buckets[w] = { a: [], e: [] };
  }
  for (var i = 0; i < anch.length; i++) {
    var s = String(anch[i] || '').trim();
    var w = s ? s.split(/\s+/).filter(Boolean).length : 1;
    if (w < 1) w = 1;
    touch(w);
    buckets[w].a.push(anch[i]);
  }
  for (var j = 0; j < extOnly.length; j++) {
    var s2 = String(extOnly[j] || '').trim();
    var w2 = s2 ? s2.split(/\s+/).filter(Boolean).length : 1;
    if (w2 < 1) w2 = 1;
    touch(w2);
    buckets[w2].e.push(extOnly[j]);
  }
  var out = [];
  for (var n = 1; n <= maxW; n++) {
    if (!buckets[n]) continue;
    var ap = buckets[n].a.slice();
    var ep = buckets[n].e.slice();
    shuffleFn(ap);
    shuffleFn(ep);
    var ai;
    for (ai = 0; ai < ap.length; ai++) out.push(ap[ai]);
    var ej;
    for (ej = 0; ej < ep.length; ej++) out.push(ep[ej]);
  }
  return out;
}

class TermSampler {
  /**
   * @param {{ shuffle: function, keys: string[] }} opts
   */
  constructor(opts) {
    this._shuffle = opts.shuffle;
    this._keys = opts.keys.slice();
    this._usedTerms = {};
    this._bulkSysOrder = {};
    this._bulkSysIdx = {};
    this._directSysOrder = {};
    this._directSysIdx = {};
    /** Legacy: pinned anchor prefix length (always 0 — full list is shuffled each init / cycle). */
    this._bulkSysPinnedLen = {};
    this._pacificBulkRecall = ['Oceania art', 'Pacific Islands art', 'Oceanic art', 'South Seas ethnographic', 'Polynesia art', 'Melanesia art'];
    this._bulkRecallMode = false;
    this._singleArchive = true;
    this._microFocus = false;
    this._fewThemesMultiSystematic = false;
    this._sectionQuickSystematic = false;
    /** When >0, first N calls to `_pickRandomFromExpanded` per theme use anchors only (set via setRuntimeFlags). */
    this._anchorWarmupDraws = 0;
    this._anchorWarmupRemaining = {};
  }

  setKeys(keys) {
    this._keys = keys.slice();
  }

  /**
   * Replace poison template lines with a random anchor (or theme key) so P1 does not spend ~2min on dead queries.
   */
  _sanitizePick(k, term) {
    if (!isWeakTemplateTerm(term)) return term;
    var anchors = expandedAnchorsForTheme(k);
    var ai;
    if (anchors && anchors.length) {
      for (ai = 0; ai < 10; ai++) {
        var a = anchors[Math.floor(Math.random() * anchors.length)];
        if (!isWeakTemplateTerm(a)) return a;
      }
    }
    if (k != null && k !== '') return String(k).replace(/_/g, ' ');
    return String(term || '').replace(/\bgem engraving\b/gi, '').replace(/\s+/g, ' ').trim() || 'art';
  }

  setRuntimeFlags(flags) {
    if (flags.bulkRecallMode != null) this._bulkRecallMode = !!flags.bulkRecallMode;
    if (flags.singleArchive != null) this._singleArchive = !!flags.singleArchive;
    if (flags.microFocus != null) this._microFocus = !!flags.microFocus;
    if (flags.fewThemesMultiSystematic != null) this._fewThemesMultiSystematic = !!flags.fewThemesMultiSystematic;
    if (flags.sectionQuickSystematic != null) this._sectionQuickSystematic = !!flags.sectionQuickSystematic;
    if (flags.anchorWarmupDraws != null) {
      var aw = parseInt(flags.anchorWarmupDraws, 10);
      this._anchorWarmupDraws = !isNaN(aw) && aw > 0 ? Math.min(8, aw) : 0;
    }
  }

  reset() {
    this._usedTerms = {};
    this._bulkSysOrder = {};
    this._bulkSysIdx = {};
    this._directSysOrder = {};
    this._directSysIdx = {};
    this._bulkSysPinnedLen = {};
    this._anchorWarmupRemaining = {};
  }

  /**
   * Random draw from expanded theme vocabulary (anchors + merged terms), with session memory.
   * Used for a small jitter fraction so not every query advances the systematic cursor.
   */
  _pickRandomFromExpanded(k) {
    if (!this._usedTerms[k]) this._usedTerms[k] = [];
    var used = this._usedTerms[k];
    var warmupLeft = this._anchorWarmupRemaining[k] | 0;
    if (warmupLeft > 0) {
      var anchorsOnly = expandedAnchorsForTheme(k);
      if (anchorsOnly && anchorsOnly.length) {
        this._anchorWarmupRemaining[k] = warmupLeft - 1;
        var unusedA = anchorsOnly.filter(function(t) { return used.indexOf(t) === -1; });
        if (!unusedA.length) unusedA = anchorsOnly.slice();
        var pickW = this._sanitizePick(k, unusedA[Math.floor(Math.random() * unusedA.length)]);
        used.push(pickW);
        return pickW;
      }
      this._anchorWarmupRemaining[k] = 0;
    }
    var anchors = expandedAnchorsForTheme(k);
    if (this._usedTerms[k].length === 0 && anchors.length) {
      var fullPool = expandedTermsForTheme(k);
      var anchorSeen = Object.create(null);
      anchors.forEach(function(t) { anchorSeen[String(t).toLowerCase()] = true; });
      var nonAnchorPool = (fullPool || []).filter(function(t) { return !anchorSeen[String(t).toLowerCase()]; });
      var useAnchorFirst = !nonAnchorPool.length || Math.random() < 0.55;
      var firstPool = useAnchorFirst ? anchors : nonAnchorPool;
      var first = this._sanitizePick(k, firstPool[Math.floor(Math.random() * firstPool.length)]);
      this._usedTerms[k].push(first);
      return first;
    }
    var a = expandedTermsForTheme(k);
    if (!a || !a.length) return k;
    var used = this._usedTerms[k];
    var unused = a.filter(function(t) { return used.indexOf(t) === -1; });
    if (!unused.length) { this._usedTerms[k] = []; unused = a.slice(); }
    var term = this._sanitizePick(k, unused[Math.floor(Math.random() * unused.length)]);
    this._usedTerms[k].push(term);
    return term;
  }

  /**
   * Legacy entry: prefer systematic shuffled walk through merged pool; occasional pure-random jitter.
   */
  randTerm(k) {
    var ord = this._bulkSysOrder[k];
    if (ord && ord.length) {
      var h = (Math.random() * 100) | 0;
      if (h >= JITTER_PCT_RANDTERM) return this.nextBulkSystematicTerm(k);
    }
    return this._pickRandomFromExpanded(k);
  }

  /**
   * Mandatory endgame fallback: prefer broad, recall-friendly terms rather than niche strings.
   */
  broadFallbackTerm(k) {
    var anchors = expandedAnchorsForTheme(k);
    if (anchors && anchors.length) {
      return anchors[Math.floor(Math.random() * anchors.length)];
    }
    if (k != null && k !== '') {
      return String(k).replace(/_/g, ' ');
    }
    return this._pickRandomFromExpanded(k);
  }

  /** Random starting index in each theme's shuffled list (full coverage still achieved over a full cycle). */
  randomizeBulkCursors() {
    var self = this;
    Object.keys(this._bulkSysOrder).forEach(function(k) {
      var ord = self._bulkSysOrder[k];
      if (!ord || !ord.length) return;
      // Section-wide: a uniform random start often lands on long niche lines (0-hit APIs for tens of seconds).
      // Bias toward the anchor-heavy prefix; systematic walk still covers the full list over rounds.
      if (self._sectionQuickSystematic) {
        var prefix = Math.max(24, Math.ceil(ord.length * 0.12));
        self._bulkSysIdx[k] = Math.floor(Math.random() * Math.min(prefix, ord.length));
      } else {
        self._bulkSysIdx[k] = Math.floor(Math.random() * ord.length);
      }
    });
  }

  initBulkSystematicTerms(keyList) {
    var self = this;
    this._bulkSysOrder = {};
    this._bulkSysIdx = {};
    this._directSysOrder = {};
    this._directSysIdx = {};
    this._bulkSysPinnedLen = {};
    keyList.forEach(function(k) {
      var terms = [];
      var anch = expandedAnchorsForTheme(k);
      var anchSet = {};
      anch.forEach(function(a) { anchSet[String(a).toLowerCase()] = true; });
      var ext = expandedTermsForTheme(k);
      var extOnly = ext.length
        ? ext.filter(function(t) { return !anchSet[String(t).toLowerCase()]; })
        : [];
      // Some mega-merged themes can accumulate large amounts of low-signal "template" terms from
      // child themes (e.g. "Cultural education", "Gallery presentation") which waste early search budget.
      // For these, keep the bulk systematic walk anchor-only; the expanded pool is still reachable via
      // random picks later (randTerm/_pickRandomFromExpanded) if needed.
      // Anchor-only bulk for themes whose expanded pools contain many ultra-niche taxonomy terms
      // that produce long streaks of empty responses in multi-archive searches.
      var anchorOnlyBulk = (
        k === 'southeast_asian' ||
        k === 'divination' ||
        k === 'witchcraft' ||
        k === 'demonology' ||
        k === 'ceremonial' ||
        k === 'hermetic' ||
        k === 'rosicrucian' ||
        k === 'theosophy' ||
        k === 'gnostic' ||
        k === 'freemasonry' ||
        k === 'enochian' ||
        k === 'natural_magic' ||
        k === 'kabbalah'
      );
      if (anch.length || extOnly.length) {
        terms = terms.concat(
          orderAnchorsThenExtByWordCount(anch, anchorOnlyBulk ? [] : extOnly, function(arr) { self._shuffle(arr); })
        );
      }
      if (!terms.length) terms.push(k);
      self._bulkSysPinnedLen[k] = 0;
      self._bulkSysOrder[k] = terms;
      self._bulkSysIdx[k] = 0;
      var directTerms = [];
      if (THEMES[k] && Array.isArray(THEMES[k].terms) && THEMES[k].terms.length) {
        directTerms = THEMES[k].terms.slice();
      }
      if (!directTerms.length) directTerms = [k.replace(/_/g, ' ')];
      self._shuffle(directTerms);
      self._directSysOrder[k] = directTerms;
      self._directSysIdx[k] = 0;
      if (self._anchorWarmupDraws > 0 && anch.length) {
        self._anchorWarmupRemaining[k] = self._anchorWarmupDraws;
      } else {
        self._anchorWarmupRemaining[k] = 0;
      }
    });
  }

  nextDirectThemeTerm(k) {
    var ord = this._directSysOrder[k];
    if (!ord || !ord.length) return this._pickRandomFromExpanded(k);
    if (this._directSysIdx[k] >= ord.length) {
      this._shuffle(ord);
      this._directSysIdx[k] = 0;
    }
    return ord[this._directSysIdx[k]++];
  }

  nextBulkSystematicTerm(k) {
    var ord = this._bulkSysOrder[k];
    if (!ord || !ord.length) return this._pickRandomFromExpanded(k);
    if (this._bulkSysIdx[k] >= ord.length) {
      this._shuffle(ord);
      this._bulkSysOrder[k] = ord;
      this._bulkSysIdx[k] = 0;
    }
    var raw = this._bulkSysOrder[k][this._bulkSysIdx[k]++];
    return this._sanitizePick(k, raw);
  }

  _jitterHash(k, a, b) {
    return ((a * 17 + b * 31 + this._keys.indexOf(k) * 11) >>> 0) % 100;
  }

  /**
   * Primary query-term picker for P1/P2/LR: mostly next in shuffled merged pool (full coverage per cycle),
   * small jitter from expanded random for API variety.
   */
  bulkTermPick(k, p1Idx, tprIdx) {
    var ord = this._bulkSysOrder[k];
    if (!ord || !ord.length) return this._pickRandomFromExpanded(k);
    if (this._jitterHash(k, p1Idx, tprIdx) < JITTER_PCT_BULK_TERM) return this._pickRandomFromExpanded(k);
    return this._sanitizePick(k, this.nextBulkSystematicTerm(k));
  }

  bulkFillTermPick(k, roundIx) {
    var ord = this._bulkSysOrder[k];
    if (!ord || !ord.length) return this._pickRandomFromExpanded(k);
    if (((roundIx * 19 + this._keys.indexOf(k) * 23) >>> 0) % 100 < JITTER_PCT_BULK_FILL) {
      return this._pickRandomFromExpanded(k);
    }
    return this._sanitizePick(k, this.nextBulkSystematicTerm(k));
  }

  lrTermsForBulkKey(k, lr) {
    return [this.bulkTermPick(k, lr, 0), this.bulkTermPick(k, lr, 1), this.bulkTermPick(k, lr, 2), k.replace(/_/g, ' ')];
  }
}

module.exports = { TermSampler };
