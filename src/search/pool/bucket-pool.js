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
  getMustMatchRe,
  universalWeakMetadataReject,
  skipRelGlossaryBridgeRescue,
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
  divinationNoiseReject,
  hermeticNoiseReject,
  alchemyNoiseReject,
  surrealismNoiseReject,
  bestiariesHerbalsNoiseReject,
  monstersNoiseReject,
  calimaNoiseReject,
  ancientEgyptNoiseReject,
  ancientGreekNoiseReject,
  gnosticMysteryNoiseReject,
  persianZoroastrianNoiseReject,
  slavicPreChristianNoiseReject,
  norseMythologyNoiseReject,
  engravingNoiseReject,
  antiqueMapsNoiseReject,
  northAmericanIndigenousNoiseReject,
  mesoamericanPreColumbianNoiseReject,
  waterMaritimeNoiseReject,
  loveCourtshipNoiseReject,
  gamesSportsNoiseReject,
  musicalInstrumentsNoiseReject,
  animalsInArtNoiseReject,
  bauhausNoiseReject,
  koreanArtNoiseReject,
  mughalArtNoiseReject,
  centralAsianNoiseReject,
  eurasianSteppeNoiseReject,
  japaneseArtNoiseReject,
  shintoNoiseReject,
  chineseSacredTaoistNoiseReject,
  northAmericanFolkMagicNoiseReject,
  himalayanNoiseReject,
  southeastAsianArtNoiseReject,
} = require('../relevance');
const {
  pacificOceaniaGeographyNoiseReject,
  mesoamericanHasBoundedPositive,
} = require('../relevance/noise-guards');

/**
 * Astrology-only supplement: proper-name / niche sampler terms often miss MUST_MATCH and anchors
 * (e.g. “William Lilly”). Universal bridge uses config vocabulary; this catches those gaps.
 */
var ASTRO_SKIP_REL_QUERY_RE = /\b(astrolog|zodiac|horoscope|planisphere|astrolab|uranomet|genitur|firmament|nakshatr|melothes|tibetan|horary|electional|lilly|stipple|ritual\s+implement)\b/i;

/** BAD_URL_RE includes /commons\/thumb\/ — Wikimedia uses that for all standard scaled previews on upload.wikimedia.org. */
function badUrlBlocksPoolRow(cleanedLower) {
  if (!cleanedLower) return false;
  if (/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//i.test(cleanedLower)) return false;
  return BAD_URL_RE.test(cleanedLower);
}

/**
 * Pacific/Oceanic themes whose MUST_MATCH check must still run during zero-pool
 * cold-start bypass.  These have large, unambiguous MUST_MATCH vocabularies, so
 * bypassing relevance entirely risks admitting unrelated rows (e.g. China missionary
 * records matching a Micronesian Art search during desperate-fill phases).
 */
// Themes that must always have their MUST_MATCH regex applied, even during the
// zero-pool cold-start bypass (zeroPoolRelevanceBypass + skipRelevance=true).
// Without this, an empty pool allows completely unrelated Met results through
// (e.g. European photogravures accepted for "Korean Art & Buddhism" because the
// pool was empty and no token match was enforced against MUST_MATCH terms).
var PACIFIC_MUST_MATCH_THEMES = new Set([
  // Pacific / Oceanic (original entries) — see also isPacificOceaniaGroupTheme() for full group coverage
  'polynesian','melanesian','aboriginal','micronesian',
  'polynesian_pacific','aboriginal_pacific',
  // Asian cultural themes equally vulnerable to cold-start garbage acceptance
  'korean','mughal','central_asian','japanese','shinto',
  'chinese_art','chinese','tibetan','mongolian',
  // Himalayan & Tibetan Buddhist: requires strict MUST_MATCH even during cold-start bypass.
  'himalayan',
  // Southeast Asian Art & Iconography: prevent broad/library junk during cold-start bypass.
  'southeast_asian',
  // Folk Magic themes are also extremely vulnerable to cold-start "folk" collisions.
  'north_american_folk_magic',
  // Art movements with very specific vocabulary that should always enforce MUST_MATCH
  'bauhaus',
  'arts_crafts',
  // Recurring forms with huge keyword collision surface area (esp. Wikimedia/library sources)
  'musical_instruments',
  'animals_in_art',
  // Civilisations: keep cold-start precise (library backends return broad "still image" junk).
  'andean',
  // Eurasian steppe: "Attila", "Siberian", "Amazon" lexical collisions + Commons noise.
  'eurasian_steppe',
  // Alchemy: V&A tags many unrelated items (Victorian photos, porcelain) with an "Alchemy" subject
  // category. Without MUST_MATCH enforcement during cold-start bypass, every such item is accepted
  // because ultraFocus single-theme searches use p1SkipRel=true (relaxed relevance for throughput).
  'alchemy',
  // Surrealism expanded: library/science backends return tons of non-artwork "text"/"diagram"/leaflet
  // records when matched on broad movement terms. Enforce MUST_MATCH even during cold-start bypass.
  'surrealism_expanded',
  // Hermeticism: "hermetic" collides with "hermetically sealed" science texts; must enforce MUST_MATCH.
  'hermetic',
]);

/** Occult / folk-magic themes: MUST_MATCH even during zero-pool liftoff (Flickr surname collisions). */
var OCCULT_MUST_MATCH_THEMES = new Set([
  'divination', 'witchcraft', 'demonology', 'apocalypse', 'ceremonial', 'grimoires',
  'theosophy', 'kabbalah', 'astrology', 'church_of_satan', 'freemasonry',
]);

function isOccultMustMatchTheme(themeKey) {
  return OCCULT_MUST_MATCH_THEMES.has(themeKey);
}

function occultBypassMustMatchOk(w, themeKey) {
  var re = getMustMatchRe(themeKey);
  if (re) {
    var txt = rowCombinedText(w).toLowerCase();
    if (!re.test(txt)) return false;
  }
  var comb = rowCombinedText(w);
  if (themeKey === 'witchcraft' && witchcraftNoiseReject(comb)) return false;
  if (themeKey === 'divination' && divinationNoiseReject(comb)) return false;
  return true;
}

function mesoamericanRowUrlBlob(w) {
  return [w.downloadUrl, w.thumbnailUrl, w.archiveUrl].filter(Boolean).join(' ');
}

function mesoamericanBypassAccept(w, themeKey) {
  var comb = rowCombinedText(w) + ' ' + mesoamericanRowUrlBlob(w);
  if (mesoamericanPreColumbianNoiseReject(comb)) return false;
  var mustRe = getMustMatchRe(themeKey);
  if (mustRe && mustRe.test(comb.toLowerCase())) return true;
  if (mesoamericanHasBoundedPositive(comb)) return true;
  return false;
}

function isPacificOceaniaGroupTheme(themeKey) {
  return !!(themeKey && THEMES[themeKey] && String(THEMES[themeKey].group || '') === 'PACIFIC & OCEANIA');
}
/** Strict list plus every catalog theme in PACIFIC & OCEANIA (niue, tokelau, …). */
function isPacificOceaniaOrListMust(themeKey) {
  return PACIFIC_MUST_MATCH_THEMES.has(themeKey) || isPacificOceaniaGroupTheme(themeKey);
}

/**
 * Generic/ambiguous words that must NOT be used as the matching token in the
 * skipRelevance token-bypass path of passesMultiArchiveRelevance().
 *
 * These words commonly appear in museum metadata that has nothing to do with the
 * theme being searched.  If the ONLY token hit is one of these words, we fall
 * through to the proper isRelevant() MUST_MATCH check instead of accepting early.
 *
 * Examples of false-positives this prevents:
 *   "cook islands" → token "cook" matches "Eliza Cook (1818-1889)" photograph
 *   "cook islands" → token "islands" matches "Philippine Islands" photograph
 *   "kimberley rock art" → token "rock" matches "Rock Drilling, Mine 1874"
 *   "marshall islands" → token "islands" matches "Cooks at Relief Camp"
 */
var BYPASS_SKIP_TOKENS = new Set([
  // Surnames / verbs / places that double as unrelated proper nouns
  'cook','cooke','cooks','cooking',
  'marshall','caroline','coral','baker','hunter','fisher','mason',
  // Generic geographic words
  'island','islands','isle','isles','bay','cape','coast','shore',
  'north','south','east','west','upper','lower','central',
  'great','little','old','new','middle',
  // Generic object/material/type words
  'art','arts','artifact','object','piece','item','work','type','form','style',
  'figure','mask','drum','shield','carving','club','paddle','canoe','boat','ship',
  'rock','stone','wood','bark','bone','shell','bead','cloth','cord','rope',
  'mine','mines','mining','camp','station',
  // People/demographic generics
  'man','men','woman','women','girl','boy','child','people','person',
  'native','tribe','tribal','indigenous','ethnic','chief','warrior',
  // Colour & common adjectives
  'black','white','brown','grey','gray','red','blue','green','gold','silver',
  // Place/building generics
  'house','home','village','town','city','county','state','country','region',
  // Ultra-common English function words that slip through the ≥4 char filter
  'that','this','with','from','into','onto','over','back','also','just',
  'have','been','were','they','them','then','than','when','what','which',
  // ── Art format / museum department words ─────────────────────────────────
  // These appear in virtually every Met/V&A artwork record (medium field or
  // department/classification) and must never serve as the sole match token.
  // "mughal & indian miniature drawing technical rendering" → "drawing" matched
  //   any Met item whose classification includes "Drawings".
  // "kizil cave painting" → "painting" matched any item in "Paintings" dept.
  // "hiroshige print" → "print" matched any item in "Prints" dept.
  'painting','paintings','drawing','drawings','print','prints',
  'portrait','portraits','sculpture','sculptures','photograph','photographs',
  'illustration','illustrations','watercolor','watercolour','watercolors','watercolours',
  'etching','etchings','engraving','engravings','lithograph','lithographs',
  'painted','printed','carved','drawn','gilded',
  // ── Generic spiritual / mythological terms ────────────────────────────────
  // "japanese deity painting" → "deity" matched "Winged deity" (Mesopotamian bronze).
  // "amaterasu sun goddess" → "goddess" matched "The Goddess Diana" (Jonghelinck).
  'deity','deities','goddess','ritual','sacred','divine','spirit','spirits',
  // ── Museum metadata boilerplate ───────────────────────────────────────────
  // Already in ANCHOR_GENERIC (isRelevant path) but were missing from skipRelevance
  // bypass filter, allowing "exhibition"/"permanent"/"collection" tokens from
  // AI-generated Korean/Mughal terms to match any Met catalog record.
  'exhibition','permanent','collection','historical','archival','technique',
  'scholarly','cultural','rendering','analysis','interpretation','attribution',
  'conservation','restoration','manuscript','document','catalog','record',
]);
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
 * Collapse Wikimedia/Flickr-style near-duplicate titles (same work, crop/detail/part variants, distinct URLs).
 * Returns a stable lowercase key or '' when too short / too generic to dedupe safely.
 */
function normalizeAggregatorTitleKey(raw) {
  var t = String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (t.length < 12) return '';
  // URL-shaped metadata (tests and some APIs): do not strip "-123" / "(2)" segments — those are path tokens, not
  // human title suffixes like "Diagram (detail 2)".
  if (/^https?:\/\//i.test(t)) {
    var u = t.split('#')[0].split('?')[0].replace(/\/+$/, '');
    if (u.length < 12) return '';
    return u.slice(0, 160);
  }
  t = t.replace(/^file:\s*/i, '');
  t = t.replace(/\.(jpe?g|png|gif|webp|svg|tiff?)\b.*$/i, '');
  var prev;
  for (var _pass = 0; _pass < 6; _pass++) {
    prev = t;
    t = t
      .replace(/\s*[\[\(](?:detail|crop|close[\s-]*up|fragment|part|section|detail\s+of)\s*\d*\s*[\]\)]\s*$/i, '')
      .replace(/\s*[\-_–—]\s*(?:detail|crop|close[\s-]*up|fragment|part|section)\s*\d*\s*$/i, '')
      .replace(/\s+(?:detail|crop|fragment)\s*[\[\(]?\s*\d+\s*[\]\)]?\s*$/i, '')
      .replace(/\s*[\[\(]?\s*(?:no\.?|№|#)\s*\d+\s*[\]\)]?\s*$/i, '')
      .replace(/\s*[\[\(]\s*\d{1,4}\s*[\]\)]\s*$/i, '')
      .replace(/\s*[_\-–—]\s*\d{1,4}\s*$/i, '')
      .replace(/\s+(?:i{1,3}|[ivxlcdm]+)\s*$/i, '')
      .replace(/\s*[,:;]\s*(?:detail|crop|fragment)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t === prev) break;
  }
  t = t.replace(/^(the|a|an|de|la|le|les|el|das|die|der|ein|eine)\s+/i, '').trim();
  if (t.length < 12) return '';
  return t.slice(0, 160);
}

function isAggregatorTitleDedupSource(src) {
  return /^Wikimedia Commons/i.test(String(src || '')) || /^Flickr Commons/i.test(String(src || ''));
}

/**
 * Multi-archive relevance only (BAD_* / anatomy already applied in _passesCommonFilters).
 */
function passesMultiArchiveRelevance(w, themeKey, term, skipRelevance, bulkRecallMode, relaxFlags) {
  if (!themeKey) return true;
  // Curated Commons category fetches are keyed by theme in WIKIMEDIA_CATEGORIES — do not re-filter with
  // isRelevant when skipRelevance+null term would otherwise force a strict match (drops entire category merge).
  if (w && w._fromCommonsCategoryTheme) {
    if (themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') {
      return mesoamericanBypassAccept(w, themeKey);
    }
    return true;
  }

  // Section-wide cold start: P1 uses skipRelevance but bridges often miss — do not starve the pool on
  // isRelevant() alone while common filters already ran (see getRelaxFlags.zeroPoolRelevanceBypass).
  if (relaxFlags && relaxFlags.zeroPoolRelevanceBypass && skipRelevance) {
    if (themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') {
      return mesoamericanBypassAccept(w, themeKey);
    }
    // Pacific/Oceanic themes have specific-enough MUST_MATCH vocabularies that we should always
    // apply them — even during zero-pool cold-start bypass — to prevent completely unrelated
    // results (e.g. Chinese missionary records appearing for Micronesian Art searches).
    if (isPacificOceaniaOrListMust(themeKey)) {
      var _pacRe = getMustMatchRe(themeKey);
      if (_pacRe) {
        var _pacTxt = rowCombinedText(w).toLowerCase();
        if (!_pacRe.test(_pacTxt)) return false;
      }
    }
    if (isPacificOceaniaGroupTheme(themeKey)) {
      var _pogTxt = rowCombinedText(w);
      if (pacificOceaniaGeographyNoiseReject(_pogTxt, themeKey)) return false;
    }
    // Even during cold-start bypass, run noise guards for themes where APIs
    // return high volumes of clearly-unrelated content.
    if (themeKey === 'engraving') {
      var _engTxt = rowCombinedText(w);
      if (engravingNoiseReject(_engTxt)) return false;
    }
    // Asian cultural themes: enforce noise guard even during cold-start bypass so that
    // a MUST_MATCH match on a broad term (e.g. "india", "japan") doesn't flood the pool
    // with unrelated Met Drawings/Paintings/Prints department results.
    if (isOccultMustMatchTheme(themeKey)) {
      if (!occultBypassMustMatchOk(w, themeKey)) return false;
    }
    if (PACIFIC_MUST_MATCH_THEMES.has(themeKey)) {
      var _asianTxt = rowCombinedText(w);
      if (themeKey === 'mughal' && mughalArtNoiseReject(_asianTxt)) return false;
      if (themeKey === 'korean' && koreanArtNoiseReject(_asianTxt)) return false;
      if (themeKey === 'central_asian' && centralAsianNoiseReject(_asianTxt)) return false;
      if (themeKey === 'eurasian_steppe' && eurasianSteppeNoiseReject(_asianTxt)) return false;
      if (themeKey === 'japanese' && japaneseArtNoiseReject(_asianTxt)) return false;
      if (themeKey === 'shinto' && shintoNoiseReject(_asianTxt)) return false;
      if (themeKey === 'chinese' && chineseSacredTaoistNoiseReject(_asianTxt)) return false;
      if (themeKey === 'north_american_folk_magic' && northAmericanFolkMagicNoiseReject(_asianTxt)) return false;
      if (themeKey === 'himalayan' && himalayanNoiseReject(_asianTxt)) return false;
      if (themeKey === 'southeast_asian' && southeastAsianArtNoiseReject(_asianTxt)) return false;
      if (themeKey === 'bauhaus' && bauhausNoiseReject(_asianTxt)) return false;
      if (themeKey === 'musical_instruments' && musicalInstrumentsNoiseReject(_asianTxt)) return false;
      if (themeKey === 'water_maritime' && waterMaritimeNoiseReject(_asianTxt)) return false;
      if (themeKey === 'love_courtship' && loveCourtshipNoiseReject(_asianTxt)) return false;
      if (themeKey === 'games_sports' && gamesSportsNoiseReject(_asianTxt)) return false;
      if (themeKey === 'animals_in_art' && animalsInArtNoiseReject(_asianTxt)) return false;
      if (themeKey === 'alchemy' && alchemyNoiseReject(_asianTxt)) return false;
      if (themeKey === 'surrealism_expanded' && surrealismNoiseReject(_asianTxt)) return false;
      if (themeKey === 'bestiaries' && bestiariesHerbalsNoiseReject(_asianTxt)) return false;
      if (themeKey === 'monsters' && monstersNoiseReject(_asianTxt)) return false;
    }
    return true;
  }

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
    // Only use tokens that are ≥5 chars AND not in the generic/ambiguous skip-list.
    // Short or common words like "cook", "islands", "rock" match unrelated museum records
    // (e.g. "cook islands" → "Eliza Cook"; "kimberley rock art" → South Africa mine photos).
    var tokens = tq.split(/[\s,;\-]+/).filter(function(p) {
      if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') && p === 'codex') return false;
      return p.length >= 5 && !BYPASS_SKIP_TOKENS.has(p);
    });
    for (var ti = 0; ti < tokens.length; ti++) {
      if (textBlob.indexOf(tokens[ti]) !== -1) {
        // Grimoires is especially vulnerable to broad occult token matches during skipRelevance.
        // Defer to stricter bridge/isRelevant checks instead of accepting on a plain token hit.
        if (themeKey === 'grimoires') break;
        if (themeKey === 'engraving' && engravingNoiseReject(combPlain)) break;
        // Maps terms contain many common words (voyage, carte, atlas, plan, chart...) that appear
        // in all kinds of museum content.  Always run the full noise guard (which enforces a strict
        // positive cartographic-signal requirement) before accepting on a token hit.
        if (themeKey === 'maps' && antiqueMapsNoiseReject(combPlain)) break;
        // North American Indigenous: reject anything lacking a genuine Indigenous cultural signal
        // before accepting on a token hit (prevents Wellcome anatomy/Muybridge matches).
        if (themeKey === 'north_american' && northAmericanIndigenousNoiseReject(combPlain)) break;
        if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
            mesoamericanPreColumbianNoiseReject(combPlain)) break;
        // Asian cultural themes: enforce positive signal requirement on every token hit to
        // prevent generic Met "Drawings"/"Paintings"/"Prints" results leaking in via broad terms.
        if (themeKey === 'korean' && koreanArtNoiseReject(combPlain)) break;
        if (themeKey === 'mughal' && mughalArtNoiseReject(combPlain)) break;
        if (themeKey === 'central_asian' && centralAsianNoiseReject(combPlain)) break;
        if (themeKey === 'eurasian_steppe' && eurasianSteppeNoiseReject(combPlain)) break;
        if (themeKey === 'japanese' && japaneseArtNoiseReject(combPlain)) break;
        if (themeKey === 'shinto' && shintoNoiseReject(combPlain)) break;
        if (themeKey === 'chinese' && chineseSacredTaoistNoiseReject(combPlain)) break;
        if (themeKey === 'north_american_folk_magic' && northAmericanFolkMagicNoiseReject(combPlain)) break;
        if (themeKey === 'himalayan' && himalayanNoiseReject(combPlain)) break;
        if (themeKey === 'southeast_asian' && southeastAsianArtNoiseReject(combPlain)) break;
        if (themeKey === 'bauhaus' && bauhausNoiseReject(combPlain)) break;
        if (themeKey === 'musical_instruments' && musicalInstrumentsNoiseReject(combPlain)) break;
        if (themeKey === 'water_maritime' && waterMaritimeNoiseReject(combPlain)) break;
        if (themeKey === 'love_courtship' && loveCourtshipNoiseReject(combPlain)) break;
        if (themeKey === 'games_sports' && gamesSportsNoiseReject(combPlain)) break;
        if (themeKey === 'animals_in_art' && animalsInArtNoiseReject(combPlain)) break;
        if (themeKey === 'alchemy' && alchemyNoiseReject(combPlain)) break;
        if (themeKey === 'surrealism_expanded' && surrealismNoiseReject(combPlain)) break;
        if (themeKey === 'bestiaries' && bestiariesHerbalsNoiseReject(combPlain)) break;
        if (themeKey === 'monsters' && monstersNoiseReject(combPlain)) break;
        if (themeKey === 'witchcraft' && witchcraftNoiseReject(combPlain)) break;
        if (themeKey === 'divination' && divinationNoiseReject(combPlain)) break;
        return true;
      }
    }
  }
  if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
      mesoamericanPreColumbianNoiseReject(combPlain)) {
    return false;
  }
  if (themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') {
    return mesoamericanBypassAccept(w, themeKey);
  }
  if (skipRelGlossaryBridgeRescue(themeKey, term, textBlob, combPlain)) return true;
  if (astrologySkipRelStemRescue(themeKey, term, combPlain)) return true;
  return isRelevant(w, themeKey);
}

function rowCombinedText(w) {
  return ((w.title || '') + ' ' + (w.description || '') + ' ' + (w.artist || '') + ' ' + (w.medium || '') + ' ' + (w.date || '')).replace(/<[^>]*>/g, '');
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
 *   _aggGlobal::  — total rows from Wikimedia/Flickr across all themes (multi-archive, both paths); cleared with clearSourceCaps()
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
 * @param {boolean} opts.sectionQuick
 * @param {number} opts.bucketCapPerSource
 * @param {boolean} opts.bulkRecallMode
 * @param {Set<string>} opts.historicalThemes
 * @param {function(): { relaxMultiFill: boolean, desperateMode: boolean }} opts.getRelaxFlags
 * @param {Set<string>|null} opts.recentUrlKeys fingerprints from prior client session searches
 * @param {function(): number|null} [opts.getTotalBuckets] liftoff cap helper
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
    this._sectionQuick = !!opts.sectionQuick;
    this._bucketCapPerSource = opts.bucketCapPerSource;
    this._bulkRecallMode = !!opts.bulkRecallMode;
    this._historicalThemes = opts.historicalThemes;
    this._getRelaxFlags = opts.getRelaxFlags;
    this._recentUrlKeys = opts.recentUrlKeys && opts.recentUrlKeys.size ? opts.recentUrlKeys : null;
    this._getTotalBuckets = typeof opts.getTotalBuckets === 'function' ? opts.getTotalBuckets : null;
    /** Number of themes in this search (for stricter dedupe when many themes × Commons). */
    this._selectedThemeCount = typeof opts.selectedThemeCount === 'number' ? opts.selectedThemeCount : 1;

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
      duplicateRejectWikimediaArtist: 0,
      duplicateRejectAggregatorTitle: 0,
      /** Top reasons within `commonFilter` (debug-only). */
      commonFilterReasons: null,
      /** Per-fetcher breakdown of commonFilterReasons (debug-only). */
      commonFilterReasonsByFetcher: null,
      /** Row-level ingest rejects (see rejectRows / rejectRowsByFetcher). */
      rejectRows: null,
      rejectRowsByFetcher: null,
    };
    this._assemblyCacheDirty = true;
  }

  _bumpCommonFilterReason(w, reason) {
    if (!reason) return;
    var ps = this.poolStats;
    if (!ps.commonFilterReasons) ps.commonFilterReasons = Object.create(null);
    ps.commonFilterReasons[reason] = (ps.commonFilterReasons[reason] || 0) + 1;
    var fk = w && w._fetcherName;
    if (!fk) return;
    if (!ps.commonFilterReasonsByFetcher) ps.commonFilterReasonsByFetcher = Object.create(null);
    if (!ps.commonFilterReasonsByFetcher[fk]) ps.commonFilterReasonsByFetcher[fk] = Object.create(null);
    ps.commonFilterReasonsByFetcher[fk][reason] = (ps.commonFilterReasonsByFetcher[fk][reason] || 0) + 1;
  }

  /**
   * Count why a row was not added to the pool (diagnostics). Uses w._fetcherName when set by bucketAdd.
   * @param {string} kind — noImageUrl | primaryMismatch | commonFilter | relevance | duplicate | badUrl | sourceCap
   */
  _rejectBump(w, kind) {
    var ps = this.poolStats;
    if (!ps.rejectRows) {
      ps.rejectRows = {
        noImageUrl: 0,
        primaryMismatch: 0,
        commonFilter: 0,
        relevance: 0,
        duplicate: 0,
        badUrl: 0,
        sourceCap: 0,
      };
    }
    if (ps.rejectRows[kind] != null) ps.rejectRows[kind]++;
    var fk = w && w._fetcherName;
    if (!fk) return;
    if (!ps.rejectRowsByFetcher) ps.rejectRowsByFetcher = Object.create(null);
    if (!ps.rejectRowsByFetcher[fk]) {
      ps.rejectRowsByFetcher[fk] = {
        noImageUrl: 0,
        primaryMismatch: 0,
        commonFilter: 0,
        relevance: 0,
        duplicate: 0,
        badUrl: 0,
        sourceCap: 0,
      };
    }
    var cell = ps.rejectRowsByFetcher[fk];
    if (cell[kind] != null) cell[kind]++;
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
      if (k.slice(0, 13) === '_aggGlobal::') delete seen[k];
      if (k === '_tpGlobal') delete seen[k];
    });
  }

  /**
   * Wikimedia/Flickr return huge pages fast — per-theme caps still allow N themes × cap rows in one pool.
   * Keep total Commons/Flickr rows well below old ceilings (~50+) so Discover stays museum-heavy and we
   * stress Commons less (rate limits). Aligns with tighter assembler aggSlotCap*.
   */
  _aggregatorGlobalPoolCap(sourceLabel) {
    if (!/wikimedia commons|flickr commons/i.test(String(sourceLabel))) return Infinity;
    if (this._singleArchive) return Infinity;
    var n = Math.max(1, this._count | 0);
    var N = Math.max(1, this._selectedThemeCount | 0);
    var liftoffTarget = Math.min(24, n);
    var tb = this._getTotalBuckets ? (this._getTotalBuckets() | 0) : liftoffTarget;
    if (tb < liftoffTarget) return 2;
    var c = Math.max(4, Math.ceil(n * 0.12));
    if (this._sectionQuick && N >= 9) {
      c = Math.min(c, Math.max(4, Math.ceil(n * 0.09)));
    } else if (this._microFocus && N <= 2 && !this._singleArchive) {
      c = Math.min(c, Math.max(5, Math.ceil(n * 0.14)));
    }
    return Math.min(22, Math.ceil(c * 1.12));
  }

  /**
   * Te Papa returns large pages quickly; per-theme caps × many Pacific themes can flood the pool vs slower
   * museums. Cap total Te Papa rows across all themes (same spirit as aggregator `_aggGlobal::*`).
   */
  _tePapaGlobalPoolCap(sourceLabel) {
    if (!/te papa tongarewa/i.test(String(sourceLabel))) return Infinity;
    if (this._singleArchive) return Infinity;
    var n = Math.max(1, this._count | 0);
    var N = Math.max(1, this._selectedThemeCount | 0);
    var c = Math.min(40, Math.max(16, Math.ceil(n * 0.5)));
    if (this._sectionQuick && N >= 9) {
      c = Math.min(c, Math.max(14, Math.ceil(n * 0.32)));
    }
    return c;
  }

  /** Tighter per-theme cap for Te Papa when multi-archive `bucketCapPerSource` is widened (e.g. few-multi). */
  _effectiveBucketCapForSource(w) {
    var base = this._bucketCapPerSource;
    if (!/te papa tongarewa/i.test(String(w.source || ''))) return base;
    if (this._singleArchive) return base;
    var n = Math.max(1, this._count | 0);
    var tp = Math.max(6, Math.min(14, Math.ceil(n / 4)));
    return Math.min(base, tp);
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

  /**
   * Session `exclude=` fingerprints match the same top API rows on repeat searches; rejecting them while the
   * pool is still thin starves totalBuckets() (single-digit pools after 20s+). Only enforce session exclude
   * once the pool is deep enough that we are clearly in “overflow / diversity” territory.
   */
  _sessionExcludeStrict() {
    var depth = this.totalBuckets();
    var floor = Math.max(64, this._count * 2);
    return depth >= floor;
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
  _commonFilterFailReason(w, themeKey, rf) {
    var seen = this._seen;

    if (!this._bulkRecallMode && !rf.desperateMode && !rf.relaxMultiFill) {
      var dateStr = String(w.date || '').trim();
      if (/^20[1-9][0-9]$/.test(dateStr)) return 'date_recentYear';
      if (this._historicalThemes.has(themeKey)) {
        var ym = dateStr.match(/(\d{4})/);
        if (ym && parseInt(ym[1], 10) > 1950) return 'date_historicalThemeTooModern';
      }
    }

    var titleLow = (w.title || '').toLowerCase();
    if (BAD_TITLE_RE.test(titleLow)) return 'bad_title';
    if (BAD_TITLE_START_RE.test(titleLow)) return 'bad_titleStart';

    var descLow = (w.description || '').toLowerCase();
    var mediumLow = ((w.medium || '') + ' ' + descLow).toLowerCase();
    if (ANATOMY_RE.test(titleLow + ' ' + descLow) && themeKey !== 'anatomy' && themeKey !== 'zoological') return 'anatomy_exclude';
    if (BAD_CLASS_RE.test(descLow)) return 'bad_class';
    if (BAD_MEDIUM_RE.test(mediumLow)) return 'bad_medium';

    if (themeKey === 'cosmological_diagrams') {
      var cosmoBad = /\bamulet\b|\bscarab\b|\bfigurine\b|\bstatuette\b|\bjewelry\b|\bornament\b|\bpendant\b|\bbrooch\b|\bring\b|\bvase\b|\bjar\b|\bvessel\b|\btile\b/i;
      if (cosmoBad.test(titleLow) || cosmoBad.test(mediumLow)) return 'theme_cosmologicalDiagrams_badObjects';
    }
    if (themeKey === 'byzantine' || themeKey === 'medieval') {
      var classicMythRE = /\bperseus\b|\bhercules\b|\beracles\b|\borpheus\b|\bapollo\b|\bvenus\b|\bbacchus\b|\bachilles\b|\bmedusa\b|\btheseus\b|\bjason\b|\boldysseus\b/i;
      if (classicMythRE.test(titleLow) && !/byzantine|orthodox|icon|mosaic|saint|sacred|holy/i.test(titleLow + ' ' + descLow)) return 'theme_medieval_classicMythLeak';
    }
    if (themeKey === 'bactrian') {
      var bactOk = /bactri|gandhara|gandharan|kushan|oxus|ai.khanoum|tillya|sogdian|central.asia|silk.road|greek.bactrian|greco.bactrian/i;
      if (!bactOk.test(titleLow + ' ' + descLow)) return 'theme_bactrian_missingAnchor';
    }
    if (themeKey === 'emblem') {
      var emblemBadRE = /automobil|auto club|adac|fahrt|wappen.*foto|photo.*wappen|uniform.*abzeichen|abzeichen|schloss.*emblem|emblem.*schloss|burg.*emblem|kulturpalast|stadtarchiv.*emblem|photo.*badge|badge.*photo/i;
      if (emblemBadRE.test(titleLow + ' ' + descLow)) return 'theme_emblem_modernBadgeNoise';
    }
    if (themeKey === 'calima') {
      var calimaTxt = titleLow + ' ' + descLow + ' ' + ((w.medium || '') + '').toLowerCase();
      if (calimaNoiseReject(calimaTxt)) return 'theme_calima_noiseReject';
    }

    if (themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') {
      var mesoSrc = String(w.source || '');
      if (/bibliotheca\s+palatina|heidelberg\s+university\s+library/i.test(mesoSrc)) {
        return 'theme_mesoamerican_heidelbergSource';
      }
      var mesoUrls = mesoamericanRowUrlBlob(w).toLowerCase();
      if (/digi\.ub\.uni-heidelberg\.de/i.test(mesoUrls)) {
        return 'theme_mesoamerican_heidelbergHost';
      }
      if (/\/cpg848\b|\/diglit\/cpg848/i.test(mesoUrls) || /\bcpg848\b/i.test(mesoUrls)) {
        return 'theme_mesoamerican_cpg848';
      }
    }

    var comb = rowCombinedText(w);
    if (themeKey === 'astrology' && astrologyNoiseReject(comb)) {
      recordBucketEarly('astrology', 'astrologyNoiseReject');
      return 'theme_astrology_noiseReject';
    }
    if (themeKey === 'church_of_satan' && churchOfSatanNoiseReject(comb)) {
      recordBucketEarly('church_of_satan', 'churchOfSatanNoiseReject');
      return 'theme_church_of_satan_noiseReject';
    }
    if (themeKey === 'freemasonry' && freemasonryNoiseReject(comb)) {
      recordBucketEarly('freemasonry', 'freemasonryNoiseReject');
      return 'theme_freemasonry_noiseReject';
    }
    if (themeKey === 'witchcraft' && witchcraftNoiseReject(comb)) {
      recordBucketEarly('witchcraft', 'witchcraftNoiseReject');
      return 'theme_witchcraft_noiseReject';
    }
    if (themeKey === 'divination' && divinationNoiseReject(comb)) {
      recordBucketEarly('divination', 'divinationNoiseReject');
      return 'theme_divination_noiseReject';
    }
    if (themeKey === 'hermetic' && hermeticNoiseReject(comb)) {
      recordBucketEarly('hermetic', 'hermeticNoiseReject');
      return 'theme_hermetic_noiseReject';
    }
    if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
        mesoamericanPreColumbianNoiseReject(comb + ' ' + mesoamericanRowUrlBlob(w))) {
      recordBucketEarly(themeKey, 'mesoamericanPreColumbianNoiseReject');
      return 'theme_mesoamerican_noiseReject';
    }
    if (themeKey === 'ancient_egypt' && ancientEgyptNoiseReject(comb)) {
      recordBucketEarly('ancient_egypt', 'ancientEgyptNoiseReject');
      return 'theme_ancient_egypt_noiseReject';
    }
    if (themeKey === 'ancient_greek' && ancientGreekNoiseReject(comb)) {
      recordBucketEarly('ancient_greek', 'ancientGreekNoiseReject');
      return 'theme_ancient_greek_noiseReject';
    }
    if (themeKey === 'gnostic' && gnosticMysteryNoiseReject(comb)) {
      recordBucketEarly('gnostic', 'gnosticMysteryNoiseReject');
      return 'theme_gnostic_noiseReject';
    }
    if ((themeKey === 'norse_mythology' || themeKey === 'norse') && norseMythologyNoiseReject(comb)) {
      recordBucketEarly(themeKey, 'norseMythologyNoiseReject');
      return 'theme_norse_noiseReject';
    }
    if (themeKey === 'persian' && persianZoroastrianNoiseReject(comb)) {
      recordBucketEarly('persian', 'persianZoroastrianNoiseReject');
      return 'theme_persian_noiseReject';
    }
    if ((themeKey === 'slavic' || themeKey === 'slavic_mythology') && slavicPreChristianNoiseReject(comb)) {
      recordBucketEarly(themeKey, 'slavicPreChristianNoiseReject');
      return 'theme_slavic_noiseReject';
    }

    if (!(rf.relaxMultiFill || this._bulkRecallMode || rf.desperateMode)) {
      var combKir = comb.toLowerCase();
      if (/\bkircher\b/i.test(combKir)) {
        var fkKir = '_cap_kircher_mention';
        var maxKir = this._microFocus ? 5 : (this._fewThemes ? 9 : 14);
        if ((seen[fkKir] || 0) >= maxKir) return 'cap_kircher';
        seen[fkKir] = (seen[fkKir] || 0) + 1;
      }
      // Prevent "folio spam" from single multi-part objects swamping the grid (common on CMA).
      // Example: dozens of separate folios from one Kammavacha manuscript.
      if (themeKey === 'southeast_asian') {
        try {
          var srcLow = String(w.source || '').toLowerCase();
          if (srcLow.indexOf('cleveland') !== -1 && /\bkammavacha\b/i.test(combKir)) {
            var u = String(w.archiveUrl || w.sourceUrl || w.downloadUrl || '').toLowerCase();
            var m = u.match(/clevelandart\.org\/art\/(\d+\.\d+)/);
            var base = m && m[1] ? m[1] : '';
            if (base) {
              var fk = '_cap_cma_kammavacha_' + base;
              var max = this._microFocus ? 2 : 4;
              if ((seen[fk] || 0) >= max) return 'cap_cma_kammavacha';
              seen[fk] = (seen[fk] || 0) + 1;
            }
          }
        } catch (e) {}
      }
      if (themeKey === 'hermetic') {
        var combFl = comb.toLowerCase();
        if (/\bfludd\b|utriusque\s+cosmi/i.test(combFl)) {
          var fkH = '_cap_hermetic_fludd';
          var maxFl = this._microFocus ? 2 : 3;
          if ((seen[fkH] || 0) >= maxFl) return 'cap_fludd';
          seen[fkH] = (seen[fkH] || 0) + 1;
        }
      }
    }

    return null;
  }

  _passesCommonFilters(w, themeKey, rf) {
    return !this._commonFilterFailReason(w, themeKey, rf);
  }

  add(w, themeKey, term, skipRelevance) {
    var buckets = this._buckets;
    var seen = this._seen;
    var poolStats = this.poolStats;

    if (!w || !w.source) return;
    if (this._singleArchive && this._primaryFetcher && !recordSourceMatchesFetcher(this._primaryFetcher, w.source)) {
      this._rejectBump(w, 'primaryMismatch');
      return;
    }

    var rf = this._getRelaxFlags();

    if (!this._singleArchive) {
      var imgUrl = (w.downloadUrl || w.thumbnailUrl || '').trim();
      if (!imgUrl) {
        this._rejectBump(w, 'noImageUrl');
        return;
      }

      var _cfr = this._commonFilterFailReason(w, themeKey, rf);
      if (_cfr) {
        this._bumpCommonFilterReason(w, _cfr);
        this._rejectBump(w, 'commonFilter');
        return;
      }

      // Europeana: many distinct image URLs share one catalog title (e.g. every folio of the Kephalaia).
      if (/^Europeana/i.test(String(w.source || ''))) {
        var _et = String(w.title || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (_et.length >= 6) {
          _et = _et.replace(/\b(p\.?\s*\d+|folio\s*[\d.ivxlc]+|plate\s*\d+|f\.?\s*\d+)\s*$/i, '').trim();
          if (_et.length >= 6) {
            var _ekey = 'eu~title::' + (themeKey || '') + '::' + _et.slice(0, 140);
            if (seen[_ekey]) {
              poolStats.duplicateRejectEuroTitle++;
              this._rejectBump(w, 'duplicate');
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
            this._rejectBump(w, 'duplicate');
            return;
          }
          seen[_wkey] = true;
        }
      }

      // Wikimedia: one artist can dominate category + term search (same postcard under many queries).
      var _rfWm = this._getRelaxFlags && this._getRelaxFlags();
      if (!(_rfWm && _rfWm.desperateMode) && /^Wikimedia Commons/i.test(String(w.source || ''))) {
        var _wmArtRaw = String(w.artist || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (_wmArtRaw.length >= 4 && _wmArtRaw !== 'unknown' && _wmArtRaw !== 'anonymous') {
          var _wmAk = 'wm~artist::' + (themeKey || '') + '::' + _wmArtRaw.slice(0, 96);
          var _wmMax = this._sectionQuick ? 2 : (this._fewThemes ? 3 : 5);
          if (this._bulkRecallMode) _wmMax = Math.min(_wmMax, 3);
          if ((seen[_wmAk] || 0) >= _wmMax) {
            poolStats.duplicateRejectWikimediaArtist++;
            return;
          }
          seen[_wmAk] = (seen[_wmAk] || 0) + 1;
        }
      }

      // Manuscript/print series across museums: many URLs differ only by folio/page while the underlying work
      // is the same bound volume. Collapse obvious folio/page variants before they flood the pool.
      var _st = normalizedSeriesWorkTitle(w.title || '');
      if (_st) {
        var _skey = 'series~title::' + (themeKey || '') + '::' + _st.slice(0, 160);
        if (seen[_skey]) {
          poolStats.duplicateRejectSeriesTitle = (poolStats.duplicateRejectSeriesTitle || 0) + 1;
          this._rejectBump(w, 'duplicate');
          return;
        }
        seen[_skey] = true;
      }

      var _rfAggT = this._getRelaxFlags && this._getRelaxFlags();
      if (!(_rfAggT && _rfAggT.desperateMode) && isAggregatorTitleDedupSource(w.source)) {
        var _aggTk = normalizeAggregatorTitleKey(w.title || '');
        if (_aggTk) {
          var _aggKey = 'agg~title::' + (themeKey || '') + '::' + _aggTk;
          var _aggMax = this._sectionQuick && this._selectedThemeCount >= 9 ? 1 : 2;
          if (this._bulkRecallMode) _aggMax = Math.min(_aggMax, 2);
          var _tbAgg = this._getTotalBuckets ? (this._getTotalBuckets() | 0) : 999;
          if (_tbAgg < Math.min(24, this._count | 0)) _aggMax = Math.min(_aggMax, 1);
          if ((seen[_aggKey] || 0) >= _aggMax) {
            poolStats.duplicateRejectAggregatorTitle = (poolStats.duplicateRejectAggregatorTitle || 0) + 1;
            this._rejectBump(w, 'duplicate');
            return;
          }
          seen[_aggKey] = (seen[_aggKey] || 0) + 1;
        }
      }

      if (!passesMultiArchiveRelevance(w, themeKey, term, skipRelevance, this._bulkRecallMode, rf)) {
        this._rejectBump(w, 'relevance');
        return;
      }

      var dlFast = cleanUrl(imgUrl).toLowerCase();
      if (badUrlBlocksPoolRow(dlFast)) {
        this._rejectBump(w, 'badUrl');
        return;
      }

      // Same caps as the single-archive branch: the multi-archive fast path used to skip them, so Commons/Flickr
      // could ingest 100+ rows while museums stayed in single digits (high-recall aggregators starve diversity).
      var stkMa = (w.source || '') + '::' + (themeKey || '');
      var relaxMa = rf.relaxMultiFill;
      var desperMa = rf.desperateMode;
      var srcMa = String(w.source || '');
      var aggCapMa = this._aggregatorGlobalPoolCap(srcMa);
      if (aggCapMa < Infinity) {
        var aggGkMa = '_aggGlobal::' + srcMa;
        if ((seen[aggGkMa] || 0) >= aggCapMa) {
          this._rejectBump(w, 'sourceCap');
          return;
        }
      }
      var tpCapMa = this._tePapaGlobalPoolCap(srcMa);
      if (!this._singleArchive && tpCapMa < Infinity) {
        if ((seen['_tpGlobal'] || 0) >= tpCapMa) {
          this._rejectBump(w, 'sourceCap');
          return;
        }
      }
      if (!(relaxMa || this._bulkRecallMode || desperMa)) {
        if ((seen['_c_' + stkMa] || 0) >= this._effectiveBucketCapForSource(w)) {
          this._rejectBump(w, 'sourceCap');
          return;
        }
      }

      var urlKeyFast = imageUrlFingerprint(imgUrl);
      var iaM = dlFast.split('?')[0].match(/archive\.org\/download\/([^/?#]+)\//i);
      var iaDed = iaM ? ('iaid::' + iaM[1].toLowerCase()) : '';
      var urlPoolKey = this._perThemeBulkPoolDedup ? (themeKey + '::' + urlKeyFast) : urlKeyFast;
      var iaPoolKey = this._perThemeBulkPoolDedup && iaDed ? (themeKey + '::' + iaDed) : iaDed;
      if (iaDed) {
        if (seen[iaPoolKey]) {
          poolStats.duplicateRejectIaDedup++;
          this._rejectBump(w, 'duplicate');
          return;
        }
      }
      if (seen[urlPoolKey]) {
        poolStats.duplicateRejectUrl++;
        this._rejectBump(w, 'duplicate');
        return;
      }
      if (this._recentUrlKeys && urlKeyFast && this._recentUrlKeys.has(urlKeyFast)) {
        if (this._sessionExcludeStrict()) {
          poolStats.duplicateRejectRecentSession++;
          this._rejectBump(w, 'duplicate');
          return;
        }
      }
      if (!this._skipGlobalUrlDedup && this._globalShownCheck(urlKeyFast)) {
        poolStats.duplicateRejectGlobal++;
        this._rejectBump(w, 'duplicate');
        return;
      }
      seen[urlPoolKey] = true;
      if (iaDed) seen[iaPoolKey] = true;
      if (!(relaxMa || this._bulkRecallMode || desperMa)) {
        seen['_c_' + stkMa] = (seen['_c_' + stkMa] || 0) + 1;
        if (tpCapMa < Infinity) {
          seen['_tpGlobal'] = (seen['_tpGlobal'] || 0) + 1;
        }
      }
      if (aggCapMa < Infinity) {
        var aggIncMa = '_aggGlobal::' + srcMa;
        seen[aggIncMa] = (seen[aggIncMa] || 0) + 1;
      }
      // Multi-archive: track Met/AIC counts for diagnostics only.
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

    if (!w.downloadUrl) {
      this._rejectBump(w, 'noImageUrl');
      return;
    }

    var _cfr2 = this._commonFilterFailReason(w, themeKey, rf);
    if (_cfr2) {
      this._bumpCommonFilterReason(w, _cfr2);
      this._rejectBump(w, 'commonFilter');
      return;
    }

    var relaxMultiFill = rf.relaxMultiFill;
    var desperateMode = rf.desperateMode;

    if (!skipRelevance && themeKey && !isRelevant(w, themeKey)) {
      this._rejectBump(w, 'relevance');
      return;
    }

    if (!(relaxMultiFill || this._bulkRecallMode || desperateMode)) {
      var metAicCap = this._microFocus ? Math.max(24, Math.min(60, this._count + 8))
        : this._fewThemes ? Math.max(8, Math.min(18, Math.ceil(this._count / 2)))
          : Math.min(120, Math.max(24, Math.ceil(this._count * 1.25)));
      if (w.source === 'Metropolitan Museum' && (seen['_m_' + themeKey] || 0) >= metAicCap) {
        this._rejectBump(w, 'sourceCap');
        return;
      }
      if (w.source === 'Art Institute of Chicago' && (seen['_a_' + themeKey] || 0) >= metAicCap) {
        this._rejectBump(w, 'sourceCap');
        return;
      }
    }

    var dlUrl = cleanUrl(w.downloadUrl || '').toLowerCase();
    if (badUrlBlocksPoolRow(dlUrl)) {
      this._rejectBump(w, 'badUrl');
      return;
    }
    var urlKey = imageUrlFingerprint(w.downloadUrl);
    var iaIdM = urlKey.match(/archive\.org\/download\/([^/?#]+)\//i);
    var iaDedup;
    if (iaIdM) {
      iaDedup = 'iaid::' + iaIdM[1].toLowerCase();
      if (seen[iaDedup]) {
        this._rejectBump(w, 'duplicate');
        return;
      }
    }
    if (seen[urlKey]) {
      this._rejectBump(w, 'duplicate');
      return;
    }
    if (this._recentUrlKeys && urlKey && this._recentUrlKeys.has(urlKey)) {
      if (this._sessionExcludeStrict()) {
        poolStats.duplicateRejectRecentSession++;
        this._rejectBump(w, 'duplicate');
        return;
      }
    }
    if (!this._skipGlobalUrlDedup && this._globalShownCheck(urlKey)) {
      this._rejectBump(w, 'duplicate');
      return;
    }
    seen[urlKey] = true;
    if (iaIdM) seen[iaDedup] = true;

    if (!(relaxMultiFill || this._bulkRecallMode || desperateMode) && !this._microFocus && w.artist && w.artist !== 'Unknown') {
      var ak = 'ar::' + (w.source || '').slice(0, 12) + '::' + (w.artist || '').slice(0, 40) + '::' + (themeKey || '');
      // Arts & Crafts: V&A / Met often tag many works by the same designer; cap lower for variety.
      var artistCap = (themeKey === 'arts_crafts')
        ? Math.max(2, Math.ceil(this._count / 12))
        : Math.max(3, Math.ceil(this._count / 8));
      if ((seen[ak] || 0) >= artistCap) {
        this._rejectBump(w, 'sourceCap');
        return;
      }
      seen[ak] = (seen[ak] || 0) + 1;
    }

    var stk = (w.source || '') + '::' + (themeKey || '');
    var srcLabPool = String(w.source || '');
    var aggCapPool = this._aggregatorGlobalPoolCap(srcLabPool);
    if (!this._singleArchive && aggCapPool < Infinity) {
      var aggGkPool = '_aggGlobal::' + srcLabPool;
      if ((seen[aggGkPool] || 0) >= aggCapPool) {
        this._rejectBump(w, 'sourceCap');
        return;
      }
    }
    var tpCapPool = this._tePapaGlobalPoolCap(srcLabPool);
    if (!this._singleArchive && tpCapPool < Infinity) {
      if ((seen['_tpGlobal'] || 0) >= tpCapPool) {
        this._rejectBump(w, 'sourceCap');
        return;
      }
    }
    if (!(relaxMultiFill || this._bulkRecallMode || desperateMode)) {
      if ((seen['_c_' + stk] || 0) >= this._effectiveBucketCapForSource(w)) {
        this._rejectBump(w, 'sourceCap');
        return;
      }
      seen['_c_' + stk] = (seen['_c_' + stk] || 0) + 1;
      if (tpCapPool < Infinity) {
        seen['_tpGlobal'] = (seen['_tpGlobal'] || 0) + 1;
      }
    }
    if (!this._singleArchive && aggCapPool < Infinity) {
      var _aggKPool = '_aggGlobal::' + srcLabPool;
      seen[_aggKPool] = (seen[_aggKPool] || 0) + 1;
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

module.exports = {
  GlobalUrlDedup,
  BucketPool,
  normalizedSeriesWorkTitle,
  normalizeAggregatorTitleKey,
  passesMultiArchiveRelevance,
  isOccultMustMatchTheme,
};
