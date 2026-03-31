# BucketPool — Improvement Recommendations

## The core problem

The two paths inside `add()` have silently diverged. Single-archive now runs approximately 15 rejection gates; multi-archive runs 6. Every filter added since the initial build landed in the single-archive branch because that is the path you test when you pick one theme and one source. The multi-archive path — which handles every real user search across all sources — is running with about half the filtering logic.

The practical consequence is that a search for `hermetic` on all sources passes rows that would be rejected on Met alone. `astrologyNoiseReject`, `churchOfSatanNoiseReject`, `freemasonryNoiseReject`, `witchcraftNoiseReject`, and `hermeticNoiseReject` are all absent from the multi-archive path. So are the `cosmological_diagrams` object filter, the `byzantine`/`medieval` classical myth guard, the `bactrian` require-signal guard, the `emblem` ADAC filter, the historical-date fence, `BAD_URL_RE`, the artist cap, and the per-source/theme cap. None of them run when more than one source is queried simultaneously.

This is the pattern that will keep recurring unless the architecture is changed to enforce a single shared filter stack.

---

## Fix 1: Unify the filter stack (highest priority)

Extract every shared filter into a `_passesCommonFilters(w, themeKey, rf)` private method that both paths call. The multi-archive path adds only what it genuinely needs to do differently (thumbnail URL acceptance, Europeana title dedup, multi-source URL keying). The single-archive path adds only what it genuinely needs to do differently (date fence, `BAD_URL_RE`, per-source/theme cap, artist cap).

```js
// New private method — called by BOTH paths, in the same order
_passesCommonFilters(w, themeKey, rf) {
  var comb = rowCombinedText(w);
  var titleLow = (w.title || '').toLowerCase();
  var descLow  = (w.description || '').toLowerCase();
  var medLow   = ((w.medium || '') + ' ' + descLow).toLowerCase();

  // 1. Universal text filters — cheapest first
  if (BAD_TITLE_RE.test(titleLow))      return false;
  if (BAD_TITLE_START_RE.test(titleLow)) return false;
  if (ANATOMY_RE.test(titleLow + ' ' + descLow) &&
      themeKey !== 'anatomy' && themeKey !== 'zoological') return false;
  if (BAD_CLASS_RE.test(descLow))  return false;
  if (BAD_MEDIUM_RE.test(medLow))  return false;

  // 2. Theme noise guards (every guard, both paths)
  if (themeRowNoiseReject(themeKey, w)) return false;
  if (themeKey === 'astrology'      && astrologyNoiseReject(comb))      { recordBucketEarly(themeKey, 'astrologyNoiseReject');      return false; }
  if (themeKey === 'church_of_satan'&& churchOfSatanNoiseReject(comb))  { recordBucketEarly(themeKey, 'churchOfSatanNoiseReject');   return false; }
  if (themeKey === 'freemasonry'    && freemasonryNoiseReject(comb))     { recordBucketEarly(themeKey, 'freemasonryNoiseReject');     return false; }
  if (themeKey === 'witchcraft'     && witchcraftNoiseReject(comb))      { recordBucketEarly(themeKey, 'witchcraftNoiseReject');      return false; }
  if (themeKey === 'hermetic'       && hermeticNoiseReject(comb))        { recordBucketEarly(themeKey, 'hermeticNoiseReject');        return false; }

  // 3. Theme-specific structural guards
  if (themeKey === 'cosmological_diagrams') {
    if (/\bamulet|scarab|figurine|statuette|jewelry|pendant|brooch|ring|vase|jar|vessel|tile\b/i
        .test(titleLow + ' ' + medLow)) return false;
  }
  if (themeKey === 'byzantine' || themeKey === 'medieval') {
    var classMythRE = /\bperseus|hercules|heracles|orpheus|apollo|venus|bacchus|achilles|medusa|theseus|jason|odysseus\b/i;
    if (classMythRE.test(titleLow) &&
        !/byzantine|orthodox|icon|mosaic|saint|sacred|holy/i.test(titleLow + ' ' + descLow)) return false;
  }
  if (themeKey === 'bactrian') {
    if (!/bactri|gandhara|gandharan|kushan|oxus|ai.khanoum|tillya|sogdian|central.asia|silk.road|greek.bactrian|greco.bactrian/i
        .test(titleLow + ' ' + descLow)) return false;
  }
  if (themeKey === 'emblem') {
    if (/automobil|auto club|adac|fahrt|wappen.*foto|photo.*wappen|uniform.*abzeichen|abzeichen|emblem.*schloss|burg.*emblem/i
        .test(titleLow + ' ' + descLow)) return false;
  }

  // 4. Repetition caps — Kircher and Fludd (both paths, same values)
  if (!(rf.relaxMultiFill || this._bulkRecallMode || rf.desperateMode)) {
    if (/\bkircher\b/i.test(comb.toLowerCase())) {
      var maxKir = this._microFocus ? 5 : this._fewThemes ? 9 : 14;
      var fkKir = '_cap_kircher';
      if ((this._seen[fkKir] || 0) >= maxKir) return false;
      this._seen[fkKir] = (this._seen[fkKir] || 0) + 1;
    }
    if (themeKey === 'hermetic' && /\bfludd\b|utriusque\s+cosmi/i.test(comb)) {
      var maxFl = this._microFocus ? 2 : 3;
      var fkFl = '_cap_hermetic_fludd';
      if ((this._seen[fkFl] || 0) >= maxFl) return false;
      this._seen[fkFl] = (this._seen[fkFl] || 0) + 1;
    }
  }

  return true;
}
```

Then `add()` becomes:

```js
add(w, themeKey, term, skipRelevance) {
  if (!w || !w.source) return;
  if (this._singleArchive && this._primaryFetcher &&
      !recordSourceMatchesFetcher(this._primaryFetcher, w.source)) return;

  var rf = this._getRelaxFlags();   // called ONCE

  if (!this._passesCommonFilters(w, themeKey, rf)) return;

  if (this._singleArchive) {
    this._addSingleArchive(w, themeKey, term, skipRelevance, rf);
  } else {
    this._addMultiArchive(w, themeKey, term, skipRelevance, rf);
  }
}
```

Every filter that does not have a documented reason to differ between paths should be in `_passesCommonFilters`. The diff from the current state is straightforward but material: 12 guards that currently only run on single-archive now run on both.

---

## Fix 2: Move the historical-date fence into common filters, with a narrow exception

Currently the date fence only fires when `!bulkRecallMode && !desperateMode && !relaxMultiFill`. The `desperateMode` exemption is the problem — a desperate fill pass on `maps` will admit 2024 screenshots from Google Maps. The fence should hold even in desperate mode, with a carve-out for cases where the date is explicitly part of an archival record (which is not detectable at this layer anyway).

```js
// In _passesCommonFilters, before BAD_TITLE_RE:
if (!this._bulkRecallMode && !rf.relaxMultiFill) {   // desperateMode no longer exempts
  var dateStr = String(w.date || '').trim();
  if (/^20[1-9][0-9]$/.test(dateStr)) return false;
  if (this._historicalThemes.has(themeKey)) {
    var ym = dateStr.match(/(\d{4})/);
    if (ym && parseInt(ym[1], 10) > 1950) return false;
  }
}
```

---

## Fix 3: Fix `themeRowNoiseReject` missing `recordBucketEarly`

Every noise guard that fires should be recorded. Currently `ancient_egypt`, `ancient_greek`, `gnostic`, `norse_mythology`, `persian`, and `slavic` guards fire through `themeRowNoiseReject` with no telemetry — the records simply vanish. The fix is either to pass a stats callback into `themeRowNoiseReject` or to inline the guards in `_passesCommonFilters` alongside the others:

```js
// Replace themeRowNoiseReject() call with inline guards that record:
var _noiseGuards = [
  ['ancient_egypt',    ancientEgyptNoiseReject],
  ['ancient_greek',    ancientGreekNoiseReject],
  ['gnostic',          gnosticMysteryNoiseReject],
  ['norse_mythology',  norseMythologyNoiseReject],
  ['norse',            norseMythologyNoiseReject],
  ['persian',          persianZoroastrianNoiseReject],
  ['slavic',           slavicPreChristianNoiseReject],
  ['slavic_mythology', slavicPreChristianNoiseReject],
  ['astrology',        astrologyNoiseReject],
  ['church_of_satan',  churchOfSatanNoiseReject],
  ['freemasonry',      freemasonryNoiseReject],
  ['witchcraft',       witchcraftNoiseReject],
  ['hermetic',         hermeticNoiseReject],
];

for (var gi = 0; gi < _noiseGuards.length; gi++) {
  if (_noiseGuards[gi][0] === themeKey && _noiseGuards[gi][1](comb)) {
    recordBucketEarly(themeKey, _noiseGuards[gi][1].name);
    return false;
  }
}
```

This eliminates `themeRowNoiseReject` as a separate function (it was adding an indirection with no benefit), gives every guard full telemetry, and makes it easy to add a new guard — just append a line to the array.

---

## Fix 4: Eliminate the double `_getRelaxFlags()` call

The multi-archive path currently calls `this._getRelaxFlags()` twice, 15 lines apart, binding the results to `rfKir` and `rfM` separately. Since `_getRelaxFlags()` reads closure state that does not change within a single `add()` call, the second call always returns the same object. Call it once, bind to `rf`, use throughout:

```js
// Before: two calls producing rfKir and rfM
var rfKir = this._getRelaxFlags();
// ... 15 lines of code ...
var rfM = this._getRelaxFlags();

// After: one call at top of add(), passed to _passesCommonFilters
var rf = this._getRelaxFlags();
```

This is in Fix 1 already but worth calling out explicitly since it's a correctness risk if `_getRelaxFlags()` ever becomes stateful.

---

## Fix 5: Fix `astrologySkipRelStemRescue` — remove the redundant `weakMetaText` parameter

The function receives both `textBlob` (lowercased, HTML-stripped) and `weakMetaText` (same content but not lowercased, not stripped). It passes `weakMetaText` to `universalWeakMetadataReject()`. The variable name implies it is a different, weaker signal — but it is exactly the same content at different processing stages. The function should receive `comb` (the HTML-stripped version) and derive what it needs internally:

```js
// Before:
function astrologySkipRelStemRescue(themeKey, term, textBlob, weakMetaText) {
  // ...
  if (universalWeakMetadataReject(weakMetaText, themeKey)) return false;

// After:
function astrologySkipRelStemRescue(themeKey, term, textBlob) {
  // ...
  if (universalWeakMetadataReject(textBlob, themeKey)) return false;  // same content, already available
```

---

## Fix 6: Document and namespace the `seen{}` key space

The `seen` object currently uses at least 10 distinct key prefixes with no documentation and inconsistent naming conventions:

| Prefix | Purpose | Set where | Cleared where |
|---|---|---|---|
| `_m_` | Met count per theme | both paths | never |
| `_a_` | AIC count per theme | both paths | never |
| `_c_` | per-source/theme cap | single-archive only | `clearSourceCaps()` |
| `ar::` | artist cap | single-archive only | `clearArtistCaps()` |
| `s1::` | subject dedup | **never set** | `clearSubjectCaps()` |
| `s2::` | subject dedup | **never set** | `clearSubjectCaps()` |
| `_cap_kircher_mention` | Kircher repetition cap | multi-archive only | never |
| `_cap_hermetic_fludd` | Fludd repetition cap | both paths | never |
| `eu~title::` | Europeana title dedup | multi-archive only | never |
| `iaid::` | Internet Archive item dedup | both paths | never |
| URL fingerprints | URL dedup | both paths | never |

Two issues stand out:

**`s1::` and `s2::` are never written.** `clearSubjectCaps()` clears keys that do not exist. Either the subject-dedup feature was removed but the clear method was kept, or it was planned but never implemented. Remove `clearSubjectCaps()` entirely or implement the feature.

**Repetition caps (`_cap_*`) are never cleared between saturation phases.** Once Kircher hits 14 across the whole search, no more Kircher results enter the pool even in desperate or saturation waves. If the pool is short and Kircher is relevant, this is wrong. `clearSourceCaps()` should also clear `_cap_*` keys, or the repetition cap should respect `desperateMode`:

```js
clearRepetitionCaps() {
  var seen = this._seen;
  Object.keys(seen).forEach(function(k) {
    if (k.slice(0, 5) === '_cap_') delete seen[k];
  });
}
```

Add a namespace constant to prevent future seen-key collisions:

```js
// Seen-key prefixes — do not use other prefixes in this object
const SK = {
  MET:      '_m_',    // Met count per theme (never cleared)
  AIC:      '_a_',    // AIC count per theme (never cleared)
  SRC_CAP:  '_c_',    // per-source/theme cap (cleared by clearSourceCaps)
  ARTIST:   'ar::',   // artist cap (cleared by clearArtistCaps)
  REPET:    '_cap_',  // repetition caps (cleared by clearRepetitionCaps)
  EURO_T:   'eu~t::', // Europeana title dedup (never cleared)
  IA_ITEM:  'iaid::', // Internet Archive item dedup (never cleared)
  // URL fingerprints stored directly as keys (never cleared)
};
```

---

## Fix 7: Extend series-dedup to Internet Archive and Wellcome

Europeana title dedup (`eu~title::`) exists because Europeana returns many variant-image rows with the same catalog title. The Internet Archive has the same problem at a higher volume: a single digitised book can yield 300 individual page results, each with a distinct URL but the same IA item identifier. The existing `iaid::` key already catches this for the single-archive path. For the multi-archive path, `iaid::` is constructed but the `iaPoolKey` uses `perThemeBulkPoolDedup` to optionally prefix with theme. This is correct.

What is missing: Wellcome Collection similarly returns multiple series images. Adding a Wellcome title-dedup analogous to the Europeana one would prevent runs of closely related Wellcome images flooding a multi-archive search:

```js
if (/^Wellcome/i.test(String(w.source || ''))) {
  var _wt = String(w.title || '').replace(/\s*\(?[Nn][Oo]\.?\s*\d+\)?\s*$/, '').trim().toLowerCase();
  if (_wt.length >= 8) {
    var _wkey = 'wc~t::' + _wt.slice(0, 120);
    if (seen[_wkey]) return;
    seen[_wkey] = true;
  }
}
```

---

## Fix 8: Add `BAD_URL_RE` to the multi-archive path

The multi-archive path checks URL for image existence (`imgUrl` must be non-empty) but never applies `BAD_URL_RE`. This regex matches thumbnail suffixes, resized image markers, and known low-quality URL patterns. Every source returns some of these. The check should be in `_passesCommonFilters` after URL fingerprinting:

```js
var dlLow = cleanUrl(imgUrl).toLowerCase();
if (BAD_URL_RE.test(dlLow)) return false;
```

---

## Fix 9: Track the `calima` guard separately

The `calima` guard is 20 lines of inline logic in the single-archive path. It is the most complex theme-specific guard in the file, and it is not a noise guard in the sense of the others — it is a precision filter that requires botanic taxonomy strings and Swedish museum metadata patterns. It belongs in `noise-guards.js` as `calimaNoiseReject()` alongside `ancientEgyptNoiseReject()`, registered in the guards array from Fix 3, and called with `recordBucketEarly`. Moving it there makes it testable in isolation and removes 20 lines of inline logic from `add()`.

---

## What the cleaned `add()` looks like after these fixes

```js
add(w, themeKey, term, skipRelevance) {
  if (!w || !w.source) return;
  if (this._singleArchive && this._primaryFetcher &&
      !recordSourceMatchesFetcher(this._primaryFetcher, w.source)) return;

  var rf = this._getRelaxFlags();
  if (!this._passesCommonFilters(w, themeKey, rf)) return;

  return this._singleArchive
    ? this._addSingleArchive(w, themeKey, term, skipRelevance, rf)
    : this._addMultiArchive(w, themeKey, term, skipRelevance, rf);
}
```

`_passesCommonFilters`: ~60 lines covering text filters, all noise guards, theme structural guards, repetition caps, date fence.

`_addSingleArchive`: ~50 lines covering `downloadUrl` check, URL dedup, IA dedup, `BAD_URL_RE`, `recentUrlKeys`, global dedup, artist cap, source/theme cap, push.

`_addMultiArchive`: ~40 lines covering `imgUrl` check, Europeana title dedup, Wellcome series dedup, `passesMultiArchiveRelevance`, URL dedup, IA dedup, `recentUrlKeys`, global dedup, push.

Total: ~150 lines across three methods instead of one 130-line function that is impossible to reason about. Every filter is in one place, runs on both paths, and produces telemetry.

---

## Migration order

1. **Fix 3** first (inline guards with `recordBucketEarly`) — zero behaviour change, adds telemetry. Gives you a week of data on which guards fire and how often before you touch anything structural.

2. **Fix 2** (`_getRelaxFlags` once) — trivial, zero risk.

3. **Fix 6** (`seen` namespace + remove dead `s1::`/`s2::`) — housekeeping, zero behaviour change.

4. **Fix 1** (extract `_passesCommonFilters`) — this is the big one. Do it in a branch, run against a recording of real search sessions (capture the `w` objects that enter and exit `add()` with their themes), verify rejection counts match before/after.

5. **Fix 7 and Fix 8** (Wellcome dedup, `BAD_URL_RE` in multi-archive) — these change multi-archive behaviour, so they come after Fix 1 is confirmed stable.

6. **Fix 9** (`calima` extraction) — move after all structural work is done.

7. **Fix 5** (`astrologySkipRelStemRescue` cleanup) — lowest priority, cosmetic.
