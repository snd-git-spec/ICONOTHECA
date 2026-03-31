'use strict';

const { expandedAnchorsForTheme, expandedTermsForTheme } = require('../../config/theme-term-pool');
const { THEMES } = require('../../config/themes');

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
    /** When >0, first N entries of bulkSysOrder are anchor-prefix (never shuffled with the tail). */
    this._bulkSysPinnedLen = {};
    this._pacificBulkRecall = ['Oceania art', 'Pacific Islands art', 'Oceanic art', 'South Seas ethnographic', 'Polynesia art', 'Melanesia art'];
    this._bulkRecallMode = false;
    this._singleArchive = true;
    this._microFocus = false;
    this._fewThemesMultiSystematic = false;
    this._sectionQuickSystematic = false;
  }

  _sectionQuickAnchorLeadLen(anchorPrefixLen) {
    if (!this._sectionQuickSystematic) return anchorPrefixLen;
    return Math.min(anchorPrefixLen, 3);
  }

  setKeys(keys) {
    this._keys = keys.slice();
  }

  setRuntimeFlags(flags) {
    if (flags.bulkRecallMode != null) this._bulkRecallMode = !!flags.bulkRecallMode;
    if (flags.singleArchive != null) this._singleArchive = !!flags.singleArchive;
    if (flags.microFocus != null) this._microFocus = !!flags.microFocus;
    if (flags.fewThemesMultiSystematic != null) this._fewThemesMultiSystematic = !!flags.fewThemesMultiSystematic;
    if (flags.sectionQuickSystematic != null) this._sectionQuickSystematic = !!flags.sectionQuickSystematic;
  }

  reset() {
    this._usedTerms = {};
    this._bulkSysOrder = {};
    this._bulkSysIdx = {};
    this._directSysOrder = {};
    this._directSysIdx = {};
    this._bulkSysPinnedLen = {};
  }

  randTerm(k) {
    if (!this._usedTerms[k]) this._usedTerms[k] = [];
    var anchors = expandedAnchorsForTheme(k);
    if (this._usedTerms[k].length === 0 && anchors.length) {
      var fullPool = expandedTermsForTheme(k);
      var anchorSeen = Object.create(null);
      anchors.forEach(function(t) { anchorSeen[String(t).toLowerCase()] = true; });
      var nonAnchorPool = (fullPool || []).filter(function(t) { return !anchorSeen[String(t).toLowerCase()]; });
      var useAnchorFirst = !nonAnchorPool.length || Math.random() < 0.55;
      var firstPool = useAnchorFirst ? anchors : nonAnchorPool;
      var first = firstPool[Math.floor(Math.random() * firstPool.length)];
      this._usedTerms[k].push(first);
      return first;
    }
    var a = expandedTermsForTheme(k);
    if (!a || !a.length) return k;
    var used = this._usedTerms[k];
    var unused = a.filter(function(t) { return used.indexOf(t) === -1; });
    if (!unused.length) { this._usedTerms[k] = []; unused = a.slice(); }
    var term = unused[Math.floor(Math.random() * unused.length)];
    this._usedTerms[k].push(term);
    return term;
  }

  /**
   * Mandatory endgame fallback: prefer broad, recall-friendly terms rather than niche strings.
   * Anchors (if present) tend to be high-signal and widely indexed; the theme label is the
   * final broad fallback.
   */
  broadFallbackTerm(k) {
    var anchors = expandedAnchorsForTheme(k);
    if (anchors && anchors.length) {
      return anchors[Math.floor(Math.random() * anchors.length)];
    }
    if (k != null && k !== '') {
      return String(k).replace(/_/g, ' ');
    }
    return this.randTerm(k);
  }

  /** Random starting index in each theme's systematic list — for anchor-pinned pools, stay in the prefix first. */
  randomizeBulkCursors() {
    var self = this;
    Object.keys(this._bulkSysOrder).forEach(function(k) {
      var ord = self._bulkSysOrder[k];
      if (!ord || !ord.length) return;
      var pin = self._bulkSysPinnedLen[k] || 0;
      if (pin > 0 && ord.length > pin) {
        if (self._sectionQuickSystematic) {
          var sectionQuickStartSpan = Math.max(pin + 1, Math.min(ord.length, pin + Math.ceil(ord.length * 0.35)));
          self._bulkSysIdx[k] = Math.floor(Math.random() * sectionQuickStartSpan);
        } else {
          self._bulkSysIdx[k] = Math.floor(Math.random() * pin);
        }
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
    /** Below this size, shuffle the whole list (legacy behaviour). Above it, keep anchors first and shuffle only the tail so huge curated lists do not bury recall-friendly queries. */
    var LARGE_POOL = 100;
    keyList.forEach(function(k) {
      var terms = [];
      var anch = expandedAnchorsForTheme(k);
      var anchSet = {};
      anch.forEach(function(a) { anchSet[String(a).toLowerCase()] = true; });
      var anchorPrefixLen = 0;
      if (anch.length) {
        terms = terms.concat(anch.slice());
        anchorPrefixLen = anch.length;
      }
      var ext = expandedTermsForTheme(k);
      if (ext.length) {
        terms = terms.concat(ext.filter(function(t) { return !anchSet[String(t).toLowerCase()]; }));
      }
      if (!terms.length) terms.push(k);
      var directTerms = [];
      if (THEMES[k] && Array.isArray(THEMES[k].terms) && THEMES[k].terms.length) {
        directTerms = THEMES[k].terms.slice();
      }
      if (!directTerms.length) directTerms = [k.replace(/_/g, ' ')];
      self._shuffle(directTerms);
      self._directSysOrder[k] = directTerms;
      self._directSysIdx[k] = 0;
      if (terms.length >= LARGE_POOL && anchorPrefixLen > 0) {
        var pinLen = self._sectionQuickAnchorLeadLen(anchorPrefixLen);
        var pinned = terms.slice(0, pinLen);
        var tail = terms.slice(pinLen);
        self._shuffle(tail);
        terms = pinned.concat(tail);
        self._bulkSysPinnedLen[k] = pinLen;
      } else {
        self._shuffle(terms);
        self._bulkSysPinnedLen[k] = 0;
      }
      self._bulkSysOrder[k] = terms;
      self._bulkSysIdx[k] = 0;
    });
  }

  nextDirectThemeTerm(k) {
    var ord = this._directSysOrder[k];
    if (!ord || !ord.length) return this.randTerm(k);
    if (this._directSysIdx[k] >= ord.length) {
      this._shuffle(ord);
      this._directSysIdx[k] = 0;
    }
    return ord[this._directSysIdx[k]++];
  }

  nextBulkSystematicTerm(k) {
    var ord = this._bulkSysOrder[k];
    if (!ord || !ord.length) return this.randTerm(k);
    if (this._bulkSysIdx[k] >= ord.length) {
      var pin = this._bulkSysPinnedLen[k] || 0;
      if (pin > 0 && ord.length > pin) {
        var head = ord.slice(0, pin);
        var tail = ord.slice(pin);
        this._shuffle(tail);
        ord = head.concat(tail);
        this._bulkSysOrder[k] = ord;
      } else {
        this._shuffle(ord);
      }
      this._bulkSysIdx[k] = 0;
    }
    return this._bulkSysOrder[k][this._bulkSysIdx[k]++];
  }

  bulkTermPick(k, p1Idx, tprIdx) {
    if (this._microFocus && !this._singleArchive && !this._bulkRecallMode) {
      var mixMf = ((p1Idx * 17 + tprIdx * 31 + this._keys.indexOf(k) * 11) % 100);
      if (p1Idx === 0) return tprIdx === 0 ? this.nextDirectThemeTerm(k) : this.broadFallbackTerm(k);
      if (mixMf < 46) return this.nextDirectThemeTerm(k);
      if (mixMf < 80) return this.broadFallbackTerm(k);
      if (mixMf < 94) return this.nextBulkSystematicTerm(k);
      return this.randTerm(k);
    }
    if (this._sectionQuickSystematic && !this._singleArchive) {
      var mixSq = ((p1Idx * 13 + tprIdx * 29 + this._keys.indexOf(k) * 7) % 100);
      return mixSq < 58 ? this.nextBulkSystematicTerm(k) : this.randTerm(k);
    }
    if (this._fewThemesMultiSystematic) {
      var mixFt = ((p1Idx * 7 + tprIdx * 13) % 100);
      // Few-theme all-archive runs are very sensitive to poisoned child vocab. Prefer the parent
      // theme's own terms and broad anchors before wandering into merged descendant tails.
      if (p1Idx === 0) {
        return tprIdx === 0 ? this.nextDirectThemeTerm(k) : this.broadFallbackTerm(k);
      }
      if (mixFt < 42) return this.nextDirectThemeTerm(k);
      if (mixFt < 76) return this.broadFallbackTerm(k);
      if (mixFt < 92) return this.nextBulkSystematicTerm(k);
      return this.randTerm(k);
    }
    if (!this._bulkRecallMode || this._singleArchive) return this.randTerm(k);
    var mix = ((p1Idx * 5 + tprIdx * 11) % 100);
    return mix < 75 ? this.nextBulkSystematicTerm(k) : this.randTerm(k);
  }

  bulkFillTermPick(k, roundIx) {
    if (this._microFocus && !this._singleArchive && !this._bulkRecallMode) {
      var fillMf = ((roundIx * 19 + this._keys.indexOf(k) * 23) % 100);
      if (roundIx < 2) return this.broadFallbackTerm(k);
      if (fillMf < 40) return this.nextDirectThemeTerm(k);
      if (fillMf < 78) return this.broadFallbackTerm(k);
      if (fillMf < 92) return this.nextBulkSystematicTerm(k);
      return this.randTerm(k);
    }
    if (this._sectionQuickSystematic && !this._singleArchive && !this._microFocus) {
      var fillMixSq = ((roundIx * 23 + this._keys.indexOf(k) * 11) % 100);
      return fillMixSq < 56 ? this.nextBulkSystematicTerm(k) : this.randTerm(k);
    }
    if (this._fewThemesMultiSystematic && !this._microFocus) {
      var fillFt = ((roundIx * 17 + this._keys.indexOf(k) * 13) % 100);
      if (roundIx < 2) return this.broadFallbackTerm(k);
      if (fillFt < 36) return this.nextDirectThemeTerm(k);
      if (fillFt < 72) return this.broadFallbackTerm(k);
      if (fillFt < 90) return this.nextBulkSystematicTerm(k);
      return this.randTerm(k);
    }
    if (!this._bulkRecallMode || this._singleArchive || this._microFocus) return this.randTerm(k);
    if (THEMES[k] && THEMES[k].group === 'PACIFIC & OCEANIA' && (roundIx % 6) === 0) {
      var mix = (roundIx + this._keys.indexOf(k) * 3) % this._pacificBulkRecall.length;
      return this._pacificBulkRecall[mix];
    }
    // Avoid label-shaped queries (e.g. single-word "Hermeticism" on every 5th round) — use curated lists only.
    return (roundIx % 3) !== 0 ? this.nextBulkSystematicTerm(k) : this.randTerm(k);
  }

  lrTermsForBulkKey(k, lr) {
    return [this.bulkTermPick(k, lr, 0), this.bulkTermPick(k, lr, 1), this.bulkTermPick(k, lr, 2), k.replace(/_/g, ' ')];
  }
}

module.exports = { TermSampler };
