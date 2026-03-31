# noise-guards.js — Improvement Recommendations

## What the file does and what it costs

`noise-guards.js` is 424 lines containing 11 guard functions. Each one returns `true` to drop a result and `false` to keep it. They run after `isRelevant()` has passed a result, catching specific patterns of false positives that MUST_MATCH and anchor matching cannot distinguish from genuine content.

The file is doing genuinely hard work — the patterns it catches are real problems discovered through observation. But it has accumulated 51 specific issues and six structural problems that make it increasingly dangerous to maintain: you cannot easily tell whether a new rule will break an existing one, and there is no way to test any of them without running a live search.

---

## The six structural problems

### 1. `churchOfSatanNoiseReject` has inverted default logic

Every other guard returns `false` (keep) by default and only returns `true` (drop) for specific matches. `churchOfSatanNoiseReject` does the opposite: it drops everything unless the text contains one of a small set of LaVey-era signals or standalone Baphomet. This means any Satanic art that predates LaVey's Church — Black Mass imagery, Witches Sabbath paintings, devil pact illustrations, grimoire frontispieces — gets silently dropped unless it happens to use LaVey's exact terminology. 

The guard was written to solve a specific problem (medieval "Satan" scenes flooding a niche theme) but has overcorrected. It needs a richer positive allow-list before the default-reject logic is appropriate. As it stands it likely drops more valid content than it passes.

### 2. `ancientEgyptNoiseReject` has a dead code path

The function rejects specific named artists (Alma-Tadema, El Greco, Poussin) then checks a large positive keep-list. If the text matches the keep-list it returns `false`. If it matches neither path — which is most results — it also returns `false`. The function never rejects by default: it only rejects the explicitly named artist blocks at the top. This means any Egyptian-looking result that isn't one of those specific artists and doesn't match the keep-list just passes through unchecked. The architecture suggests a default reject was intended but was never implemented.

### 3. `hasFoo()` inner helpers are defined four times separately

`hasSlavicMythFolkSignal`, `hasNorseMythContext`, `hasPersianCultureSignal`, and the anonymous Norse context check are all defined as inner functions inside their respective guards. They cannot be called from other guards or from `universalWeakMetadataReject`. The Persian signal in particular gets checked in the Persian guard but a duplicate version of the same pattern would be needed in any guard that needs to distinguish genuine Persian cultural content from noise — which is exactly the kind of cross-theme reasoning that becomes necessary as the theme list grows.

### 4. The large single regexes are unmaintainable

Three functions contain regexes with 20–40 alternations on a single line:
- `astrologyNoiseReject` positive allow-list (line 58): 40+ patterns, ~400 characters
- `ancientEgyptNoiseReject` keep-list (line 227): 50+ patterns, ~800 characters  
- `ancientGreekNoiseReject` keep-list (line 241): 15+ patterns, ~300 characters

You cannot test whether any individual pattern in these regexes works. You cannot see whether two patterns overlap. You cannot tell whether a new pattern you add conflicts with an existing one. When one of these regexes breaks — and they will, through a typo or an unescaped character — the failure mode is silent: results are either all dropped or all kept.

### 5. 73 of 84 themes have no guard

The file covers 11 themes. The remaining 73 rely entirely on MUST_MATCH and the generic `universalWeakMetadataReject`. Some of those 73 themes have themes narrow enough that MUST_MATCH is sufficient. But many — particularly in AFRICAN & DIASPORIC, INDIGENOUS AMERICAS, PACIFIC & OCEANIA, and ABRAHAMIC RELIGIONS — have MUST_MATCH keyword lists that include broad terms ("nigeria", "ghana", "west africa") that will generate substantial noise from travel photography, ethnographic collections with sparse metadata, and colonial-era archive material that is technically related but of poor quality for the Iconotheca's purposes.

### 6. Comments document symptoms not causes

The comments in the file say things like `// Sirius sports clubs` and `// Mortlake / Acts of the Apostles` without explaining what search term triggered the result, what API returned it, or why MUST_MATCH didn't catch it. When you come back to this code in six months the comment gives you no information about whether the rule is still needed or whether it could be generalised.

---

## Recommendations by priority

### Priority 1: Fix the broken architecture before adding any new rules

**Fix `churchOfSatanNoiseReject`'s inverted logic.** The function needs a richer positive allow-list before defaulting to reject. Add explicit allowances for pre-LaVey Satanic imagery:

```js
function churchOfSatanNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // Strong LaVey-era / Thelemic / Éliphas Lévi signals — always keep
  if (/(?:anton\s+)?lav[eé]y|laveyan|satanic bible|church of satan|nine satanic statements
      |order of the trapezoid|sigil of baphomet|inverted pentagram as satanic symbol
      |eliphas\s+l[eé]vi|l[eé]vi.*baphomet|goat of mendes|dogme et rituel
      |walpurgisnacht.*satanic|peter gilmore|blanche barton/ix.test(t)) return false;

  // Standalone Baphomet without Christian narrative framing — keep
  if (/\bbaphomet\b/i.test(t) && !/(temptation of christ|saint michael|archangel michael
      |last judg(e?ment)|descent into hell|seven deadly sins|devil.*rebuked)/ix.test(t)) return false;

  // Pre-LaVey Satanic / occult imagery that is genuinely relevant
  if (/(witches sabbath|sabbat.*devil|black mass|devil pact|pact with the devil
      |selling soul|selling the soul|compactum.*diaboli|faust.*mephisto|mephistopheles
      |gilles de rais|bluebeard|satanic ritual|satanic panic.*art|hans baldung.*witch
      |francisco goya.*sabat|aquelarre|sabbath.*witch|devil worship.*print
      |demonic possession.*illustrat|exorcism.*woodcut|hell mouth|mouth of hell)/ix.test(t)) return false;

  // Christian narrative contexts — drop (medieval Satan scenes, not CoS art)
  return true;
}
```

**Fix `ancientEgyptNoiseReject`'s dead code path.** Change the final `return false` to `return true` and confirm this is the intended behaviour, OR restructure so the keep-list is an explicit gate after which unmatched results are rejected:

```js
// After the named-artist blocks and before the keep-list:
var keep = /(pharaoh|book of the dead|...) /i.test(t);
if (keep) return false;    // Strong Egyptological signal — keep
return true;               // No signal — drop (was incorrectly returning false)
```

**Extract the inner helpers to module level.** Move `hasSlavicMythFolkSignal`, `hasNorseMythContext`, `hasPersianCultureSignal` to the top of the file. Add `hasEgyptologicalSignal`, `hasAlchemicalSignal`, `hasGnosticSignal` using the same content currently in the keep-lists:

```js
// Module-level — available to any guard
function hasEgyptologicalSignal(t) {
  return /(pharaoh|book of the dead|canopic|ushabti|hieroglyph|dynasty|
           karnak|luxor|abu simbel|saqqara|tutankhamun|ramesses|nefertiti)/i.test(t);
}

function hasAlchemicalSignal(t) {
  return /(alchem|chymic|hermetic|athanor|alembic|philosopher.?s stone|
           lapis philosophorum|splendor solis|rosarium philosophorum|
           michael maier|heinrich khunrath|musaeum hermeticum)/i.test(t);
}
```

### Priority 2: Break the monolithic regexes into named arrays

Replace every single-line regex with 20+ alternations with a named array of strings compiled once at module load. This makes them testable, readable, and safe to extend:

```js
// Instead of:
if (/(zodiac|horoscope|astrolab|planisphere|constellation|celestial (chart|map...)...)/i.test(t)) return false;

// Do this:
var ASTROLOGY_POSITIVE_SIGNALS = [
  // Instruments and charts
  'astrolab', 'planisphere', 'armillary', 'volvelle', 'orrery', 'ephemeris',
  // Named works and authors
  'tycho brahe', 'uranienborg', 'albumasar', 'ptolemy', 'kepler', 'copernicus',
  'de sphaera', 'tetrabiblos', 'almagest', 'sacrobosco', 'apianus',
  'cellarius', 'flamsteed', 'bayer', 'burritt',
  // Visual subjects
  'zodiac', 'horoscope', 'constellation', 'zodiac man', 'homo signorum',
  'melothesia', 'geomantic', 'sternzeichen', 'tierkreiszeichen',
  // Celestial objects
  'celestial chart', 'celestial map', 'celestial globe', 'celestial sphere', 'celestial atlas',
  'star chart', 'star atlas', 'star map', 'sky map',
  // Time and calendar
  'calendar page for january', 'calendar page for february', /* etc */
  'book of hours.*calendar', 'medieval calendar.*horoscope',
  'golden number.*moon', 'lunar node', 'eclipse',
  // Asian zodiac
  'nine luminaries', 'navagraha', 'navagrahas', 'nine planets',
  'hour of the rat', 'hour of the ox', /* etc */
  '12 signs of the zodiac', 'twelve signs',
];

var _astrologyPositiveRe = new RegExp(
  ASTROLOGY_POSITIVE_SIGNALS.map(function(s) { return '(?:' + esc(s) + ')'; }).join('|'), 'i'
);

function astrologyNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (_astrologyPositiveRe.test(t)) return false;
  // ... specific noise blocks follow
}
```

This pattern should be applied to the keep-lists in `ancientEgyptNoiseReject`, `ancientGreekNoiseReject`, `gnosticMysteryNoiseReject`, and `norseMythologyNoiseReject`.

### Priority 3: Add comments that explain causality not symptoms

Every block should document: what MUST_MATCH keyword triggered this false positive, what API returned it, what search term caused it. This information is invaluable when deciding whether to keep, generalise, or remove a rule. The current format:

```js
// Sirius sports clubs
if (/\b(ik|if|fc)\s+sirius\b.../i.test(t)) return true;
```

Should become:

```js
// MUST_MATCH "sirius" (star in astrology MUST list) matched Swedish sports clubs named Sirius.
// Primarily from Europeana/Finna when search term "sirius star ancient" is used.
// IK Sirius, IF Sirius are Uppsala-based clubs with strong Europeana presence.
if (/\b(ik|if|fc|si)\s+sirius\b.../i.test(t)) return true;
```

This takes 2 extra lines and makes the rule reviewable by someone who wasn't there when the noise was observed.

### Priority 4: Add guards for the highest-noise unguarded themes

Based on which themes are most likely to generate systematic false positives from their MUST_MATCH vocabulary, these should be prioritised for new guards:

**`west_african`** — MUST_MATCH "nigeria", "ghana", "west africa" pulls travel photography, colonial-era ethnographic records, and modern news images from DPLA and Europeana. Need a guard that rejects modern press photographs and travel snapshots while keeping museum objects and ethnographic prints.

**`buddhist`** — MUST_MATCH "buddha" and "buddhism" matches: decorative Buddha statues in garden centres (Flickr), modern meditation photography, tourist snapshots of temples. A guard checking for museum provenance signals or iconographic terms would help.

**`islamic`** — MUST_MATCH "arabic", "quran", "ottoman" generates: news photography, modern political imagery, contemporary architecture photography. Need to distinguish historical Islamic art from contemporary Muslim contexts.

**`medieval`** — Very broad MUST_MATCH. "Gothic", "romanesque", "manuscript" pull in: Gothic Revival architecture (19th century), Gothic fiction cover art, contemporary medieval-themed games and illustrations.

**`botanical`** — MUST_MATCH "botanical", "herbal", "flora" generates: modern botanical garden photography, contemporary plant identification images, garden lifestyle photography. 

**`maps`** — MUST_MATCH "map", "chart", "atlas" generates: modern road maps, contemporary geographic charts, historical maps of non-art subjects (military campaigns, railroad routes).

For each of these, the pattern should follow the `astrologyNoiseReject` model: start with a strong positive allow-list of the signals that confirm genuine content, then add specific reject blocks for observed false-positive patterns.

### Priority 5: Standardise the architecture across all guards

Every guard should follow the same pattern so the logic is predictable:

```js
function themeNameNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // 1. POSITIVE GATE — strong subject signals always pass, no matter what else is in the text
  if (_themeNamePositiveRe.test(t)) return false;

  // 2. SPECIFIC FALSE POSITIVE BLOCKS — named patterns observed from real API results
  // [comment: MUST_MATCH "keyword" + API source + search term that triggered it]
  if (/specific false positive pattern/i.test(t)) return true;

  // 3. DEFAULT — keep by default (never drop unless explicitly matched above)
  return false;
}
```

`churchOfSatanNoiseReject` is the only function that violates step 3. The Egypt function violates step 1 (no compiled positive re) and effectively has no step 3 (returns false unconditionally).

### Priority 6: Add a test harness

The guards have no tests. This is the single most dangerous aspect of the file: every rule is a hypothesis that has never been verified to be correct. A bad rule that drops valid content is invisible — you just get fewer results and don't know why.

The test structure is simple because the functions are pure:

```js
// test/noise-guards.test.js
const guards = require('../relevance/noise-guards');

describe('astrologyNoiseReject', () => {
  const keep = [
    { text: 'Zodiac Man, Wellcome Collection manuscript', reason: 'zodiac man keep-list' },
    { text: 'De Sphaera, illuminated manuscript, 15th century', reason: 'named work' },
    { text: 'Tycho Brahe uranienborg observatory illustration', reason: 'named astronomer' },
    { text: 'Horoscope nativity chart, Arabic manuscript', reason: 'horoscope + chart' },
  ];
  const drop = [
    { text: 'IK Sirius vs Djurgården, football, 1962, Europeana', reason: 'Swedish sports club' },
    { text: 'View of Natal, South Africa, 1890, geographic atlas', reason: 'natal geographic' },
    { text: 'Van Dyck, Portrait of a Lady, oil on canvas', reason: 'unrelated portrait' },
    { text: 'Regulus, Roman general, dragged by bull, fresco', reason: 'Regulus general' },
  ];

  keep.forEach(({ text, reason }) => {
    it(`keeps: ${reason}`, () => {
      expect(guards.astrologyNoiseReject(text)).toBe(false);
    });
  });
  drop.forEach(({ text, reason }) => {
    it(`drops: ${reason}`, () => {
      expect(guards.astrologyNoiseReject(text)).toBe(true);
    });
  });
});
```

The keep-list and reject-list for each guard should be built from real examples observed in production — the same examples that motivated each rule in the first place. If you have logs of false positives and false negatives from searches, those become your test fixtures directly.

---

## Per-function specific fixes

### `astrologyNoiseReject`
- Break the 40-alternation positive allow-list into `ASTROLOGY_POSITIVE_SIGNALS` array
- Extend the Sirius block to include Scandinavian equivalents from other countries (not just Swedish IK/IF)
- Add a comment to line 93 explaining why Quranic manuscripts appear in astrology results (search term "arabic geomantic" or "islamic astrology" retrieves them)
- Generalise the `tNoAuthor` pattern from Norse into a shared `stripAuthorWord()` utility that any guard can use

### `churchOfSatanNoiseReject`
- Expand the positive allow-list with pre-LaVey Satanic imagery (Sabbat, Black Mass, devil pacts, Faust illustrations)
- Add accent-insensitive match for Éliphas Lévi (`l[eé]vi`)
- Document explicitly: this guard is intended to block medieval Christian narrative art where Satan appears as a character in a story, not as a subject of occult veneration

### `alchemyNoiseReject`
- Add `hasAlchemicalSignal()` as module-level helper
- Reconsider the Tarocchi block — cosmic-principles Tarocchi cards appear in esoteric searches legitimately. The block should only fire when the text is clearly about the game series, not when there are also alchemical terms
- Add guards for: metallurgy/blacksmithing results (furnace + iron + medieval = alchemy false positive), herbalism/botany (Europeana botanical returns on "herbal chemistry" terms), numismatics (medieval coins match "philosopher's stone" MUST_MATCH sometimes)
- Add a comment explaining "The Blessed Mother" (line 179) — presumably a specific catalog record pattern from one source

### `ancientEgyptNoiseReject`
- Fix the dead code path: change final `return false` to `return true`
- Break the enormous keep-list into `EGYPT_POSITIVE_SIGNALS` array
- Extract `hasEgyptologicalSignal()` as module-level function
- Add guard for Victorian Orientalist paintings (Gérôme, Bridgman, Frederick Goodall) which appear on "ancient egypt painting" searches but are 19th-century European imagination
- Add guard for modern Egyptian tourism photography

### `ancientGreekNoiseReject`
- Narrow the Piranesi block — Piranesi produced the *Vasi, Candelabri, Cippi* series and *Antichità Romane* which are genuinely relevant to classical archaeology. Only block his clearly unrelated capricci and architectural fantasy prints
- Extract the Romanian Orthodox block into a named sub-function `isRomanianOrthodoxMetadata()` for readability
- Add a comment to the Japanese screen block explaining "Pan" is in MUST_MATCH for symposium (Greek drinking culture) and also matches "Pan Lang" (Chinese painter) and East Asian "pan flute" hits

### `gnosticMysteryNoiseReject`
- Fix the lion block: the check for "pair" (line 292) should only apply when pair appears in a non-Mithraic context. Change to require absence of mithraic/gnostic signal before rejecting on "pair"
- Add guard for medical diagnostic terms (MRI, CAT scan, diagnosis — "gnosis" substring)
- Add guard for "orthodox" Christian imagery that matches via "orphic" substring or similar

### `persianZoroastrianNoiseReject`
- Move `hasPersianCultureSignal` to module level
- Add comments to every unexplained block: "cyclamen" (Cyclamen persicum is a species named after Persia — appears in Europeana botanical collections), Irish politicians (unclear — needs investigation), Cribb and Foote Queensland (unclear — needs investigation before this rule is kept)
- Reconsider the Damascus block: Sasanian territory, Zoroastrian fire temples in Syria, and the Umayyad Mosque context all make Damascus adjacent to Persian cultural history. Consider requiring additional non-Persian signals before rejecting

### `slavicPreChristianNoiseReject`
- Expand `hasSlavicMythFolkSignal` to include Vasnetsov alone as sufficient signal (not requiring companion myth terms)
- Reconsider the Vladimir Cathedral / Kiev block — it rejects any cathedral reference, but many Vasnetsov murals in Kiev cathedrals ARE the subject of Slavic mythology scholarship. Change to require specific Orthodox liturgical terms rather than any cathedral context
- Add guards for: Soviet propaganda art (matches "warrior", "perun" substitutes), Russian nationalist political imagery (matches "firebird", "motherland"), contemporary Russian game/film merchandise

### `norseMythologyNoiseReject`
- Replace the fragile `tNoAuthor` string manipulation with a proper word-boundary check: match `\bthor\b` (whole word) rather than substring `thor`, which would eliminate the author-word problem entirely without string manipulation
- Break the 35-alternation Valhalla hotel/street block into a named array
- Reconsider the martyr block: "Martyrdom of St Olaf" and "Martyrdom of King Edmund" are Norse-adjacent and would currently be dropped. Add an exception for named Norse/Viking saints
- Add a comment explaining why Wagner's Ring Cycle is in `hasNorseMythContext` — it is a primary visual source for Norse mythology in museum collections (opera costume designs, production paintings, etc.)

### `faerieArtNoiseReject`
- This function currently only blocks Brewster carriage designs. It needs guards for the actual systematic false positives that will arise from "fairy" searches:
  - Modern fantasy illustration (Magic the Gathering art, D&D sourcebook illustrations — Flickr/Internet Archive)
  - Butterfly/insect collections where "fairy" appears in collector notes
  - Flower photography tagged "fairy" (Flickr)
  - Botanical prints where "fairy" appears in common plant names (fairy foxglove, fairy primrose)
  - Contemporary children's book illustration

### `universalWeakMetadataReject`
- Extend the group filter to cover additional groups beyond ESOTERIC: INDIGENOUS AMERICAS and PACIFIC & OCEANIA also get systematic Portable Antiquities noise when search terms are broad
- Replace the brittle all-caps regex (line 34) with a more robust check — use `text.toUpperCase() === text` combined with a length check rather than the current character-class approach which breaks on German/Scandinavian characters
- Consider adding a general "modern digital photograph metadata" block: rows where the only text is a file reference number, a photographer credit, or a rights statement with no cultural content words

---

## The comment standard going forward

Every rule added to this file should follow this format:

```js
// SOURCE: [which API/source emits this]
// TRIGGER: [which MUST_MATCH keyword or search term retrieves it]
// PATTERN: [what the false positive looks like]
// EXAMPLE: "Exact title or description of a real result that triggered this rule"
if (/specific_pattern/i.test(t)) return true;
```

This means when you look at any rule a year later you can answer: is this still a problem? Has the API changed? Can this be generalised? Is the underlying MUST_MATCH the real issue?

---

## What to measure

The guards have no metrics. You don't know how often each guard fires, whether some guards never fire, or whether a guard is dropping things it shouldn't. The minimum useful instrumentation is a counter per guard function:

```js
// In SearchStats (diagnostics/stats.js):
this.noiseGuardDrops = Object.create(null);
this.noiseGuardKeeps = Object.create(null);

// In each guard call site (isRelevant or bucketAdd):
var dropped = themeGuard(combText);
var key = themeKey + '.' + guardName;
if (dropped) ctx.stats.noiseGuardDrops[key] = (ctx.stats.noiseGuardDrops[key] || 0) + 1;
else         ctx.stats.noiseGuardKeeps[key] = (ctx.stats.noiseGuardKeeps[key] || 0) + 1;
```

This costs almost nothing and would tell you after each search: which guards are firing, on which themes, and at what rate. A guard that fires 0 times across 1000 searches either works perfectly (the noise was fixed at source) or was never needed. A guard that fires 500 times on a theme returning 6 results is probably over-broad.
