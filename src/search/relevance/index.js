'use strict';
const { THEME_ANCHORS, THEMES, MUST_MATCH } = require('../../config/themes');
const RELEVANCE_LEN4 = require('../../config/terms-relevance-allowlists');
const filters = require('./filters');
const {
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
  divinationNoiseReject,
  grimoiresNoiseReject,
  hermeticNoiseReject,
  alchemyNoiseReject,
  ancientEgyptNoiseReject,
  ancientGreekNoiseReject,
  ancientRomanNoiseReject,
  gnosticMysteryNoiseReject,
  persianZoroastrianNoiseReject,
  slavicPreChristianNoiseReject,
  norseMythologyNoiseReject,
  universalWeakMetadataReject,
  occultRevivalClusterNoiseReject,
  faerieArtNoiseReject,
  calimaNoiseReject,
  engravingNoiseReject,
  jewishManuscriptsNoiseReject,
  medievalGothicNoiseReject,
  byzantineOrthodoxNoiseReject,
  impressionismNoiseReject,
  spanishGoldenAgeNoiseReject,
  surrealismNoiseReject,
  bestiariesHerbalsNoiseReject,
  monstersNoiseReject,
  antiqueMapsNoiseReject,
  northAmericanIndigenousNoiseReject,
  mesoamericanPreColumbianNoiseReject,
  waterMaritimeNoiseReject,
  loveCourtshipNoiseReject,
  gamesSportsNoiseReject,
  musicalInstrumentsNoiseReject,
  animalsInArtNoiseReject,
  bauhausNoiseReject,
  northAmericanFolkMagicNoiseReject,
  himalayanNoiseReject,
  southeastAsianArtNoiseReject,
  koreanArtNoiseReject,
  mughalArtNoiseReject,
  centralAsianNoiseReject,
  eurasianSteppeNoiseReject,
  japaneseArtNoiseReject,
  shintoNoiseReject,
  chineseSacredTaoistNoiseReject,
  artsCraftsNoiseReject,
  anatomyNoiseReject,
  pacificOceaniaGeographyNoiseReject,
} = require('./noise-guards');
const noiseGuardStats = require('./noise-guard-stats');

const BAD_TITLE_RE = filters.BAD_TITLE_RE;
const BAD_TITLE_START_RE = filters.BAD_TITLE_START_RE;
const BAD_CLASS_RE = filters.BAD_CLASS_RE;
const BAD_MEDIUM_RE = filters.BAD_MEDIUM_RE;
const BAD_URL_RE = filters.BAD_URL_RE;
const ANATOMY_RE = filters.ANATOMY_RE;

// Short tokens (default) — superseded by terms-relevance-allowlists for theme/group
var OCEANIA_TERM_LEN4 = new Set(['fiji','tiki','moai','kava','tapa','niue','ulu','hula','tabu','tapu','fale','vaka','motu','iwi','hapu','fono']);

function len4TermAllowed(t, themeKey) {
  var low = t.toLowerCase();
  if (OCEANIA_TERM_LEN4.has(low)) return true;
  if (RELEVANCE_LEN4.byTheme && RELEVANCE_LEN4.byTheme[themeKey] && RELEVANCE_LEN4.byTheme[themeKey].indexOf(low) >= 0) return true;
  var grp = THEMES[themeKey] && THEMES[themeKey].group;
  if (grp && RELEVANCE_LEN4.byGroup && RELEVANCE_LEN4.byGroup[grp] && RELEVANCE_LEN4.byGroup[grp].indexOf(low) >= 0) return true;
  return false;
}
/** Wrap theme noise guard; records per-search invocation/drop counts for diagnostics. */
function invokeNoiseGuard(guardName, rejectFn, text) {
  var dropped = rejectFn(text);
  noiseGuardStats.recordGuardInvocation(guardName, dropped);
  return dropped;
}

// 5–6 char catalog words to ignore when relaxing term-based relevance (avoid "roman", "dutch", "ocean", etc.)
var TERM_WORD_MIN5_SKIP = new Set([
  'photo','print','scene','study','image','plate','paper','album','board','canvas','ivory','roman','style','dutch','indian','asian','china','japan','korea','human','child','woman','group','still','river','coast','north','south','east','west','book','cover','title','page','night','day','first','great','small','large','early','later','black','white','green','brown','house','church','saint','angel','death','birth','water','color','frame','panel','sheet','views','ocean','portrait','landscape','figure','detail','interior','exterior','classical','modern','ancient','medieval','gothic','baroque','victorian','renaissance','subject','genre','seascape','animal','horse','tower','castle','bridge','street','village','market','nature','greek','latin','flemish','french','english','british','american','german','italian','spanish','russian','dutch','still','life','panel','album','brush','paint','drawn','paper','ivory','ebony','silver','golden','bronze','marble','wooden','carved','dated','signed','artist','museum','collection','object','number','period','century','school','circle','manner','follower','after','before','style','manuscript','drawing','painting','etching','engrav','lithogr','waterco','gouache','tempera','miniature','sketch','design','illustr','author','edition','volume','folio','sheet','plate','state','proof','impression'
]);

// ── MUST_MATCH regex cache (lazy, one per theme) ──────────────────────────────
var _mustMatchCache = {};
var _anchorCache    = {};

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Split-word leaks from NATURAL & SCIENTIFIC THEME_ANCHORS ("plant engraving" → "engraving", etc.).
var LEAKY_BOTANICAL_ANCHOR = new Set(['illustrated', 'engraving', 'woodcut', 'print', 'anatomy']);
var LEAKY_ZOOLOGICAL_ANCHOR = new Set(['illustrated', 'engraving', 'woodcut', 'print', 'natural', 'history', 'animal', 'book']);
var LEAKY_ANATOMY_ANCHOR = new Set(['engraving', 'medical', 'diagram']);

// Single-token anatomy MUST_MATCH terms that substring-match unrelated copy ("muscle" in "muscular", etc.).
var ANATOMY_MUST_WORD_BOUNDARY = new Set([
  'muscle', 'surgical', 'circulatory', 'skull', 'embryo', 'obstetric', 'dissect',
]);
/** "codex" from anchor phrases matches European manuscripts (Codex Manesse) during skipRelevance bridge. */
var LEAKY_MESOAMERICAN_ANCHOR = new Set(['codex']);

function getMustMatchRe(themeKey) {
  if (_mustMatchCache[themeKey] !== undefined) return _mustMatchCache[themeKey];
  var kws = MUST_MATCH[themeKey];
  if (!kws || !kws.length) {
    _mustMatchCache[themeKey] = null;
    return null;
  }
  // Gnostic: substring leaks — agnostic→gnostic, diagnosis→gnosis, dimorphic→orphic, cathartic→cathar, etc.
  var parts = kws.map(function(kw) {
    if (themeKey === 'gnostic' && String(kw).indexOf(' ') === -1) {
      return '\\b' + esc(kw) + '\\b';
    }
    if (themeKey === 'anatomy' && String(kw).indexOf(' ') === -1 && ANATOMY_MUST_WORD_BOUNDARY.has(String(kw))) {
      return '\\b' + esc(kw) + '\\b';
    }
    return esc(kw);
  });
  _mustMatchCache[themeKey] = new RegExp(parts.join('|'), 'i');
  return _mustMatchCache[themeKey];
}

// Generic art words that appear in almost every museum result — excluded from anchor matching
var ANCHOR_GENERIC = new Set([
  // Visual art basics
  'painting','drawing','print','prints','portrait','photograph','photographs',
  'illustration','picture','image','artwork','poster','colour','color',
  'black','white','scene','study','plate','figure','detail','panel',
  'sheet','paper','canvas','board','album','verso','recto',
  // Descriptive adjectives (too common)
  'ancient','modern','early','later','large','small','great','first',
  // Ultra-common nouns that appear in any museum description
  'medium','spirit','golden','silver','ritual','magic','order','world',
  'light','earth','water','flame','cross','forms','thought','revival',
  'society','rider','trance','research','writing','automatic','esoteric',
  'levitation','nature','scene','stage','works','place','style','genre',
  // Single geographic/religious/common words that cause false-positive anchor matches
  // (these should only pass via MUST_MATCH compound phrases, not anchor single-word hits)
  'altar','charm','sacred','imagery','prayer','gospel','church','saint',
  'healing','balkan','slavic','celtic','nordic','tribal','native','ritual',
  // Common art/format words too general for anchor discrimination
  'miniature','shrine','vision','temple','figure','symbol','scroll',
  'sculpture','textile','ceramic','woodwork','lacquer','bronze','vessel',
  // Activity/practice words that appear in any culture's museum records
  'ceremonial','funerary','warrior','burial','ancestor','offering',
  'procession','incantation','shaman','healer','diviner','priest',
  // Physical/material descriptors common across all cultures
  'stick','relief','carving','tattoo','weaving','loom','tapa','cord',
  'islands','coastal','region','culture','people','tradition','craft',
  // Short words that leak through anchor RE into unrelated European art
  // 'wheel' → "The Giant Wheel" (Piranesi) matched Buddhist Art via 'dharma wheel'
  // 'lotus' → matches lotus-shaped decorative items across all cultures
  // 'dharma' → 6 chars, appears in any South/East Asian religious context
  // 'dragon' → appears in Chinese export ware, heraldry, medieval art, everywhere
  'wheel','lotus','dharma','dragon','tiger','crane',
  // 'persian' → "a Persian city" in a Flemish Bible illustration matched Islamic Art
  'persian','arabic',
  // 'field' → military "field mounting" diagrams matched Color Field Art anchors
  // 'pleroma' → botanical genus "Pleroma kunthianum" matched Gnostic search terms
  'field','pleroma',
  // 'greek' → any artwork with "Greek, Attic" in artist metadata matched Greek Folk Magic
  // 'emblem' → "Emblem of the God Shiva" matched Rosicrucian via 'alchemical emblem book' anchor
  // 'design' → city planning diagrams matched Anthroposophy via 'goetheanum design' anchor
  // 'forms' → too generic; anthroposophy MUST_MATCH handles legitimate results
  // 'servitor' → "author of The Servitor" (1716 poem) matched Chaos Magic anchor
  // 'chaos' → stray mentions of "chaos" in descriptions leak into Chaos Magic
  'greek','emblem','design','forms','servitor','chaos',
  // 'circle' → "Circle of Taddeo" artist attribution matched Ceremonial Magic 'magical circle'
  // 'cross' → any religious cross image matched Rosicrucian 'rose cross'/'rosy cross' anchors
  // 'inner' → "Inner Circuits" (Chicago Plan) matched Anthroposophy 'inner light steiner'
  // 'diagram' → Tibetan manuscript "with Diagrams" matched Anthroposophy 'steiner lecture diagram'
  // 'hungarian' → any Hungarian item matched Hungarian Folk Magic
  // 'saint-martin' → Paris street address "rue Saint-Martin" matched Martinism search terms
  'circle','cross','inner','diagram','hungarian','saint-martin',
  // 'deity' → "Winged deity" (Mesopotamian bronze) matched Shinto via 'japanese deity' anchor word
  // 'goddess' → "The Goddess Diana" (Jonghelinck, European) matched Shinto via 'amaterasu sun goddess'
  'deity','deities','goddess',
  // Common first names that leak from compound anchor phrases (e.g. "walter gropius design" → "walter"
  // matched "Walter Dowson" at Wellcome; "oskar schlemmer stage" → "oskar" matches any person named Oskar)
  'walter','oskar','lothar','kaspar',
  // Generic institutional/workshop terms that appear in all art traditions
  // ("workshop of taddeo gaddi", "school of rembrandt", etc.) — should never be sole anchor match
  'school','workshop',
  // 'field' → military "field mounting, gun position" matched Color Field Art
  // 'land' → Dutch "op het land" (countryside) + Danish landscapes matched Land Art
  // 'movement' → "Movement" by Marsden Hartley matched Mexican Muralism via 'muralist movement'
  // 'pleroma' → botanical genus Pleroma kunthianum matched Gnosticism 'pleroma gnosis'
  // 'renaissance' → "'Renaissance' Fringe" silk textile matched High Renaissance
  'field','land','movement','pleroma','renaissance',
  // Buddhism is too broad for hyper-specific cultural themes (Khotanese, Gaya, etc.)
  // — specific Buddhist themes use MUST_MATCH compound terms instead
  'buddhist','buddhism',
  // Common names / surnames that appear in unrelated objects (e.g. Smith & Wesson)
  'smith','joseph','thomas','george','james','henry','william','robert',
  // Met / museum boilerplate — match almost every object when used as search-term rescue (≥7 chars)
  'historical','collection','accessioned','accession','including','probably','possibly','bequest','described',
  // Stop words / prepositions / conjunctions
  'about','after','from','with','into','upon','over','like','also',
  'their','other','which','while','these','those','through','between'
]);

function getAnchorRe(themeKey) {
  if (_anchorCache[themeKey] !== undefined) return _anchorCache[themeKey];
  var anchors = THEME_ANCHORS[themeKey];
  if (!anchors || !anchors.length) { _anchorCache[themeKey] = null; return null; }
  // OR on significant anchor words — but exclude generic art vocabulary
  // that would match almost any museum result.
  var words = [];
  anchors.forEach(function(a) {
    a.toLowerCase().split(/\s+/).forEach(function(w) {
      if (w.length < 5 || ANCHOR_GENERIC.has(w)) return;
      if (themeKey === 'botanical' && LEAKY_BOTANICAL_ANCHOR.has(w)) return;
      if (themeKey === 'zoological' && LEAKY_ZOOLOGICAL_ANCHOR.has(w)) return;
      if (themeKey === 'anatomy' && LEAKY_ANATOMY_ANCHOR.has(w)) return;
      if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
          LEAKY_MESOAMERICAN_ANCHOR.has(w)) return;
      words.push(esc(w));
    });
  });
  // Astrology anchors include short stems (wheel, sphere, chart, hours, birth, signs) that
  // substring-match unrelated museum copy (wheelbarrow, atmosphere, Charter, wheelbarrow Van Gogh).
  var pattern = words.join('|');
  if (themeKey === 'astrology' && words.length) {
    var astroPluralOk = { manuscript: 1, diagram: 1, globe: 1, instrument: 1, constellation: 1 };
    var seenPat = {};
    pattern = words.map(function(w) {
      if (w === 'sphere' || w === 'spheres') return '\\bspheres?\\b';
      if (w === 'signs') return '\\bsigns?\\b';
      if (astroPluralOk[w]) return '\\b' + w + 's?\\b';
      return '\\b' + w + '\\b';
    }).filter(function(p) {
      if (seenPat[p]) return false;
      seenPat[p] = 1;
      return true;
    }).join('|');
  }
  _anchorCache[themeKey] = words.length ? new RegExp(pattern, 'i') : null;
  return _anchorCache[themeKey];
}
// ── isRelevant ────────────────────────────────────────────────────────────────
function isRelevant(w, themeKey) {
  var re = getMustMatchRe(themeKey);
  if (!re) return true; // no filter → accept all

  var text = ((w.title||'')+' '+(w.description||'')+' '+(w.artist||'')+' '+(w.medium||'')+' '+(w.date||''))
               .replace(/<[^>]*>/g,'');

  function occultClusterNoiseDrop(txt) {
    return invokeNoiseGuard('occultRevivalClusterNoiseReject', function(tx) {
      return occultRevivalClusterNoiseReject(tx, themeKey, w.title);
    }, txt);
  }

  if (universalWeakMetadataReject(text, themeKey)) return false;
  if (invokeNoiseGuard('pacificOceaniaGeographyNoiseReject', function(tx) {
    return pacificOceaniaGeographyNoiseReject(tx, themeKey);
  }, text)) return false;

  if (re.test(text)) {
    if (themeKey === 'astrology' && invokeNoiseGuard('astrologyNoiseReject', astrologyNoiseReject, text)) return false;
    if (themeKey === 'church_of_satan' && invokeNoiseGuard('churchOfSatanNoiseReject', churchOfSatanNoiseReject, text)) return false;
    if (themeKey === 'freemasonry' && invokeNoiseGuard('freemasonryNoiseReject', freemasonryNoiseReject, text)) return false;
    if (themeKey === 'witchcraft' && invokeNoiseGuard('witchcraftNoiseReject', witchcraftNoiseReject, text)) return false;
    if (themeKey === 'divination' && invokeNoiseGuard('motion_tarotNoiseReject', divinationNoiseReject, text)) return false;
    if (themeKey === 'grimoires' && invokeNoiseGuard('grimoiresNoiseReject', grimoiresNoiseReject, text)) return false;
    if (themeKey === 'hermetic' && invokeNoiseGuard('hermeticNoiseReject', hermeticNoiseReject, text)) return false;
    if (themeKey === 'alchemy' && invokeNoiseGuard('alchemyNoiseReject', alchemyNoiseReject, text)) return false;
    if (themeKey === 'surrealism_expanded' && invokeNoiseGuard('surrealismNoiseReject', surrealismNoiseReject, text)) return false;
    if (themeKey === 'bestiaries' && invokeNoiseGuard('bestiariesHerbalsNoiseReject', bestiariesHerbalsNoiseReject, text)) return false;
    if (themeKey === 'monsters' && invokeNoiseGuard('monstersNoiseReject', monstersNoiseReject, text)) return false;
    if (themeKey === 'ancient_egypt' && invokeNoiseGuard('ancientEgyptNoiseReject', ancientEgyptNoiseReject, text)) return false;
    if (themeKey === 'ancient_greek' && invokeNoiseGuard('ancientGreekNoiseReject', ancientGreekNoiseReject, text)) return false;
    if (themeKey === 'ancient_roman' && invokeNoiseGuard('ancientRomanNoiseReject', ancientRomanNoiseReject, text)) return false;
    if (themeKey === 'gnostic' && invokeNoiseGuard('gnosticMysteryNoiseReject', gnosticMysteryNoiseReject, text)) return false;
    if (themeKey === 'persian' && invokeNoiseGuard('persianZoroastrianNoiseReject', persianZoroastrianNoiseReject, text)) return false;
    if ((themeKey === 'slavic' || themeKey === 'slavic_mythology') && invokeNoiseGuard('slavicPreChristianNoiseReject', slavicPreChristianNoiseReject, text)) return false;
    if ((themeKey === 'norse_mythology' || themeKey === 'norse') && invokeNoiseGuard('norseMythologyNoiseReject', norseMythologyNoiseReject, text)) return false;
    if (themeKey === 'faerie_art' && invokeNoiseGuard('faerieArtNoiseReject', faerieArtNoiseReject, text)) return false;
    if (themeKey === 'engraving' && invokeNoiseGuard('engravingNoiseReject', engravingNoiseReject, text)) return false;
    if ((themeKey === 'jewish' || themeKey === 'hebrew_manuscripts') && invokeNoiseGuard('jewishManuscriptsNoiseReject', jewishManuscriptsNoiseReject, text)) return false;
    if (themeKey === 'medieval' && invokeNoiseGuard('medievalGothicNoiseReject', medievalGothicNoiseReject, text)) return false;
    if (themeKey === 'byzantine' && invokeNoiseGuard('byzantineOrthodoxNoiseReject', byzantineOrthodoxNoiseReject, text)) return false;
    if (themeKey === 'impressionism' && invokeNoiseGuard('impressionismNoiseReject', impressionismNoiseReject, text)) return false;
    if (themeKey === 'spanish_golden_age' && invokeNoiseGuard('spanishGoldenAgeNoiseReject', spanishGoldenAgeNoiseReject, text)) return false;
    if (themeKey === 'maps' && invokeNoiseGuard('antiqueMapsNoiseReject', antiqueMapsNoiseReject, text)) return false;
    if (themeKey === 'north_american' && invokeNoiseGuard('northAmericanIndigenousNoiseReject', northAmericanIndigenousNoiseReject, text)) return false;
    if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
        invokeNoiseGuard('mesoamericanPreColumbianNoiseReject', mesoamericanPreColumbianNoiseReject, text)) return false;
    if (themeKey === 'musical_instruments' && invokeNoiseGuard('musicalInstrumentsNoiseReject', musicalInstrumentsNoiseReject, text)) return false;
    if (themeKey === 'water_maritime' && invokeNoiseGuard('waterMaritimeNoiseReject', waterMaritimeNoiseReject, text)) return false;
    if (themeKey === 'love_courtship' && invokeNoiseGuard('loveCourtshipNoiseReject', loveCourtshipNoiseReject, text)) return false;
    if (themeKey === 'games_sports' && invokeNoiseGuard('gamesSportsNoiseReject', gamesSportsNoiseReject, text)) return false;
    if (themeKey === 'animals_in_art' && invokeNoiseGuard('animalsInArtNoiseReject', animalsInArtNoiseReject, text)) return false;
    if (themeKey === 'bauhaus' && invokeNoiseGuard('bauhausNoiseReject', bauhausNoiseReject, text)) return false;
    if (themeKey === 'anatomy' && invokeNoiseGuard('anatomyNoiseReject', anatomyNoiseReject, text)) return false;
    if (themeKey === 'arts_crafts' && invokeNoiseGuard('artsCraftsNoiseReject', artsCraftsNoiseReject, text)) return false;
    if (themeKey === 'north_american_folk_magic' && invokeNoiseGuard('northAmericanFolkMagicNoiseReject', northAmericanFolkMagicNoiseReject, text)) return false;
    if (themeKey === 'himalayan' && invokeNoiseGuard('himalayanNoiseReject', himalayanNoiseReject, text)) return false;
    if (themeKey === 'southeast_asian' && invokeNoiseGuard('southeastAsianArtNoiseReject', southeastAsianArtNoiseReject, text)) return false;
    if (themeKey === 'korean' && invokeNoiseGuard('koreanArtNoiseReject', koreanArtNoiseReject, text)) return false;
    if (themeKey === 'mughal' && invokeNoiseGuard('mughalArtNoiseReject', mughalArtNoiseReject, text)) return false;
    if (themeKey === 'central_asian' && invokeNoiseGuard('centralAsianNoiseReject', centralAsianNoiseReject, text)) return false;
    if (themeKey === 'eurasian_steppe' && invokeNoiseGuard('eurasianSteppeNoiseReject', eurasianSteppeNoiseReject, text)) return false;
    if (themeKey === 'japanese' && invokeNoiseGuard('japaneseArtNoiseReject', japaneseArtNoiseReject, text)) return false;
    if (themeKey === 'shinto' && invokeNoiseGuard('shintoNoiseReject', shintoNoiseReject, text)) return false;
    if (themeKey === 'chinese' && invokeNoiseGuard('chineseSacredTaoistNoiseReject', chineseSacredTaoistNoiseReject, text)) return false;
    if (occultClusterNoiseDrop(text)) return false;
    return true;
  }

  // Search-term word hit — OR on significant words from the query phrase. ≥7 chars
  // always; 5–6 if not a generic catalog word; 4 for a small Oceanic allowlist
  // (so "maori", "tonga", "samoa", "fiji" etc. can rescue thin museum metadata).
  // BAD_TITLE_RE still screens obvious junk.
  if (w._searchTerm) {
    var termWords = w._searchTerm.toLowerCase().split(/\s+/)
      .filter(function(t){
        if (ANCHOR_GENERIC.has(t)) return false;
        // "sirius" alone matches sports clubs; real hits use MUST_MATCH or longer phrases.
        if (themeKey === 'astrology' && (t === 'sirius' || t === 'natal')) return false;
        if (themeKey === 'gnostic' && (t === 'lion' || t === 'leo')) return false;
        if (themeKey === 'church_of_satan' && (t === 'satan' || t === 'devil' || t === 'demons')) return false;
        // "boat"/"boating" from "Renoir luncheon boating party"; "dance" from "Renoir dance city"
        if (themeKey === 'impressionism' && (t === 'boat' || t === 'boating' || t === 'dance')) return false;
        // "holy" from "Murillo Holy Family"; "spanish" alone is too generic
        if (themeKey === 'spanish_golden_age' && (t === 'holy' || t === 'spanish' || t === 'trinity')) return false;
        // Generic geographic/travel words extracted from map-term phrases that match
        // unrelated content (war photos, travel engravings, ancient art, etc.)
        if (themeKey === 'maps' && (
          t === 'cotton'    || t === 'thomas'    ||  // existing
          t === 'voyage'    ||  // "dampier voyage" → V&A "Voyage Pittoresque" x8
          t === 'ottoman'   ||  // "Ottoman cartography" → NYPL mosque
          t === 'ancient'   ||  // "ecumene ancient" → Princeton Egyptian bronzes
          t === 'survey'    ||  // "ordnance survey" → V&A Science random objects
          t === 'america'   ||  // "lewis clark route map" → Wellcome South America
          t === 'africa'    ||  // "africa map historical" → Wellcome Ethiopia
          t === 'london'    ||  // "rocque london" → Wellcome London street scenes
          t === 'england'   ||  // "saxton england wales" → Wellcome balloon England
          t === 'japan'     ||  // "japanese woodblock map" → Wellcome Russo-Japanese War
          t === 'arctic'    ||  // "arctic exploration" → polar expedition photos
          t === 'western'   ||  // "fremont western exploration" → too generic
          t === 'pilot'     ||  // "pilot book" → aviation pilot photos
          t === 'passage'   ||  // "northwest passage" → building passages
          t === 'section'   ||  // "geological map section" → cross-sections broadly
          t === 'britannia' ||  // "ogilby britannia" → MFA ships named Britannia
          t === 'prospect'  ||  // "prospect town" → photography prospects
          t === 'discovery' ||  // "america discovery map" → V&A board games
          t === 'route'     ||  // "lewis clark route map" → route diaries, etc.
          t === 'china'     ||  // "selden map china" → Chinese art broadly
          t === 'korea'     ||  // "kangnido map korea" → Korean art broadly
          t === 'india'     ||  // "india map historical" → Indian art broadly
          t === 'panorama'  ||  // "panorama city" → Flickr photographic panoramas
          t === 'smith'     ||  // "william smith strata" → pilot boat paintings, sewage specs
          // People names that appear in maps terms but match unrelated people broadly
          t === 'bowen'     ||  // "Emanuel Bowen atlas" → I.T. Bowen Lithographic portraits (Yale x12)
          t === 'kitchin'   ||  // "thomas kitchin atlas" → military records, civil war, congress (Wikimedia)
          t === 'pierre'    ||  // "Pierre Desceliers/Mortier" → Pierre Joseph Redouté botanicals (Met)
          t === 'louis'     ||  // "Louis Renard atlas" → Jacques Louis David Lavoisier portrait (Met)
          t === 'james'     ||  // "James Cook" → "Jameson, James S." expedition books
          t === 'george'    ||  // "George Vancouver" → various "George" contexts
          t === 'william'   ||  // "William Roy/Smith" → any "William" broadly
          t === 'franklin'  ||  // "Franklin expedition Arctic" → Benjamin/John Franklin broadly
          // Generic descriptive words from map-production terms
          t === 'engraved'  ||  // "city view engraved" → any engraved decorative object (V&A x20+)
          t === 'coloured'  ||  // "hand coloured antique map" → any coloured artwork (V&A)
          t === 'printed'   ||  // "woodblock printed map" → any printed item
          t === 'copper'    ||  // "copper plate engraved" → copper objects (V&A)
          t === 'vellum'    ||  // "portolan vellum map" → vellum manuscripts broadly
          t === 'plate'     ||  // "copper plate engraved" → botanical print plates (Met x4)
          // Generic geographic adjectives / directions
          t === 'north'     ||  // "north" from various → "North Carolina", congressional portraits
          t === 'south'     ||  // "south" from various → "South America" broadly
          t === 'northern'  ||  // "northern paradise" → too generic
          t === 'southern'  ||  // "great southern continent" → "southern Pacific Ocean"
          t === 'scotland'  ||  // "william roy great map scotland" → Turner Blair Athol etchings
          t === 'wales'     ||  // "saxton england wales" → "New South Wales" chemistry paper
          t === 'guiana'    ||  // "el dorado lake parime guiana" → Surinam expedition book
          // Other generic words
          t === 'mundi'     ||  // "mappa mundi" → Dürer's Salvator Mundi painting (Met)
          t === 'roque'     ||  // "john rocque" → "St. Roque's Chapel" (V&A Science)
          t === 'american'  ||  // US map terms → "Modern American library economy" (Open Library)
          t === 'polar'     ||  // "Franklin Arctic polar" → polar sea expedition narratives
          t === 'pacific'   ||  // "cook pacific chart" → "missionary voyage to Pacific"
          t === 'expedition'||  // "Arctic exploration" → Open Library expedition books broadly
          t === 'military'  ||  // "military fortification map" → military records broadly
          t === 'vignette'  ||  // "decorated map vignette" → "West Africa Vignettes" (NYPL)
          t === 'historical'   // "historical map" → "Historical and local Bath guide" (Wellcome)
        )) return false;
        if (themeKey === 'grimoires' && (t === 'demon' || t === 'demons' || t === 'devil' || t === 'satan' || t === 'lucifer' || t === 'fallen' || t === 'angels')) return false;
        // "magic" matches magical/magic realism in generic museum copy; these themes need compound MUST_MATCH hits.
        if ((themeKey === 'european_folk_magic' || themeKey === 'north_american_folk_magic' || themeKey === 'latin_american_folk_magic') && t === 'magic') return false;
        // Generic geographic / demographic words extracted from north_american search terms that
        // match unrelated European, Asian, or medical content (Wellcome anatomy, V&A Asian sculpture, etc.)
        if (themeKey === 'north_american' && (
          t === 'north'       ||  // "north american" → Wellcome N. American medical works
          t === 'american'    ||  // same as above
          t === 'native'      ||  // "native" alone → Wellcome "native plants of Britain"
          t === 'indigenous'  ||  // too broad on its own
          t === 'arctic'      ||  // "arctic art" → polar expedition photos
          t === 'plains'      ||  // "plains" alone → European landscape paintings
          t === 'eastern'     ||  // "eastern woodland" → anything tagged Eastern art
          t === 'western'     ||  // "western" alone → western genre broadly
          t === 'california'  ||  // "california basket" → Muybridge / general CA photos
          t === 'pueblo'      ||  // "pueblo" alone matches Spanish colonial "pueblo"
          t === 'woodland'    ||  // "woodland beadwork" → general woodland/forest paintings
          t === 'coast'       ||  // "northwest coast" → coastal paintings broadly
          t === 'pacific'     ||  // "pacific northwest" → Pacific Ocean/travel broadly
          t === 'culture'     ||  // "plains culture" → generic museum usage
          t === 'great'       ||  // "great plains" → "Great Wall", "Great Britain" broadly
          t === 'hunting'     ||  // "hunting" alone → European hunting scenes
          t === 'ceremony'    ||  // "ceremony" → generic ceremony/ritual broadly
          t === 'dance'       ||  // "dance" → European genre painting, Degas, etc.
          t === 'basket'      ||  // "basket" alone → European still life
          t === 'mask'        ||  // "mask" alone → theatrical/venetian/African masks
          t === 'bear'        ||  // "bear clan crest" → European heraldic bears
          t === 'raven'       ||  // "raven totem" → Poe, heraldry, gothic art
          t === 'eagle'       ||  // "eagle crest" → heraldic eagle broadly
          t === 'horse'       ||  // "horse stealing ledger" → European equestrian art
          t === 'crow'        ||  // "crow beadwork" → bird paintings
          t === 'mound'       ||  // "mound builder" → agricultural mounds broadly
          t === 'stone'       ||  // "medicine wheel stone" → any stone sculpture
          t === 'carved'      ||  // "carved box" → any carved object
          t === 'painted'     ||  // "painted buffalo hide" → any painted work
          t === 'pipe'        ||  // "catlinite pipe" → any pipe-related art
          t === 'drum'        ||  // "inuit drum" → any drum/music broadly
          t === 'vision'      ||  // "vision quest" → general visionary art
          t === 'medicine'    ||  // "medicine bundle" → European medical history
          t === 'ghost'       ||  // "ghost dance" → any ghost/apparition art
          t === 'totem'       ||  // "totem" alone matches anthropology broadly
          t === 'art'           // too generic for this theme
        )) return false;
        // "kimberley" for aboriginal/pacific themes: the word is shared with the South African diamond-mine
        // region; allow only if the result text also contains an Oceanic/Aboriginal context word.
        // (Handled below in the post-match noise guard rather than at the filter stage.)
        if (t.length >= 7) return true;
        if (t.length === 4 && len4TermAllowed(t, themeKey)) return true;
        if (t.length >= 5 && !TERM_WORD_MIN5_SKIP.has(t)) return true;
        return false;
      })
      .map(function(t) {
        var e = esc(t);
        // Short tokens (≤6 chars) use word boundaries to prevent substring false-positives:
        // "plane" must not match "airplane" or "biplane"; "fire" must not match "firefox".
        // Longer tokens (7+ chars) are specific enough that substring matching is acceptable.
        return t.length <= 6 ? ('\\b' + e + '\\b') : e;
      });
    if (termWords.length > 0) {
      var anyRe = new RegExp(termWords.join('|'), 'i');
      if (anyRe.test(text)) {
        if (themeKey === 'astrology' && invokeNoiseGuard('astrologyNoiseReject', astrologyNoiseReject, text)) return false;
        if (themeKey === 'church_of_satan' && invokeNoiseGuard('churchOfSatanNoiseReject', churchOfSatanNoiseReject, text)) return false;
        if (themeKey === 'freemasonry' && invokeNoiseGuard('freemasonryNoiseReject', freemasonryNoiseReject, text)) return false;
        if (themeKey === 'witchcraft' && invokeNoiseGuard('witchcraftNoiseReject', witchcraftNoiseReject, text)) return false;
        if (themeKey === 'grimoires' && invokeNoiseGuard('grimoiresNoiseReject', grimoiresNoiseReject, text)) return false;
        if (themeKey === 'hermetic' && invokeNoiseGuard('hermeticNoiseReject', hermeticNoiseReject, text)) return false;
        if (themeKey === 'alchemy' && invokeNoiseGuard('alchemyNoiseReject', alchemyNoiseReject, text)) return false;
        if (themeKey === 'surrealism_expanded' && invokeNoiseGuard('surrealismNoiseReject', surrealismNoiseReject, text)) return false;
        if (themeKey === 'bestiaries' && invokeNoiseGuard('bestiariesHerbalsNoiseReject', bestiariesHerbalsNoiseReject, text)) return false;
        if (themeKey === 'monsters' && invokeNoiseGuard('monstersNoiseReject', monstersNoiseReject, text)) return false;
        if (themeKey === 'ancient_egypt' && invokeNoiseGuard('ancientEgyptNoiseReject', ancientEgyptNoiseReject, text)) return false;
        if (themeKey === 'ancient_greek' && invokeNoiseGuard('ancientGreekNoiseReject', ancientGreekNoiseReject, text)) return false;
        if (themeKey === 'ancient_roman' && invokeNoiseGuard('ancientRomanNoiseReject', ancientRomanNoiseReject, text)) return false;
        if (themeKey === 'gnostic' && invokeNoiseGuard('gnosticMysteryNoiseReject', gnosticMysteryNoiseReject, text)) return false;
        if (themeKey === 'persian' && invokeNoiseGuard('persianZoroastrianNoiseReject', persianZoroastrianNoiseReject, text)) return false;
        if ((themeKey === 'slavic' || themeKey === 'slavic_mythology') && invokeNoiseGuard('slavicPreChristianNoiseReject', slavicPreChristianNoiseReject, text)) return false;
        if ((themeKey === 'norse_mythology' || themeKey === 'norse') && invokeNoiseGuard('norseMythologyNoiseReject', norseMythologyNoiseReject, text)) return false;
        if (themeKey === 'faerie_art' && invokeNoiseGuard('faerieArtNoiseReject', faerieArtNoiseReject, text)) return false;
        if (themeKey === 'engraving' && invokeNoiseGuard('engravingNoiseReject', engravingNoiseReject, text)) return false;
        if ((themeKey === 'jewish' || themeKey === 'hebrew_manuscripts') && invokeNoiseGuard('jewishManuscriptsNoiseReject', jewishManuscriptsNoiseReject, text)) return false;
        if (themeKey === 'medieval' && invokeNoiseGuard('medievalGothicNoiseReject', medievalGothicNoiseReject, text)) return false;
        if (themeKey === 'byzantine' && invokeNoiseGuard('byzantineOrthodoxNoiseReject', byzantineOrthodoxNoiseReject, text)) return false;
        if (themeKey === 'impressionism' && invokeNoiseGuard('impressionismNoiseReject', impressionismNoiseReject, text)) return false;
        if (themeKey === 'spanish_golden_age' && invokeNoiseGuard('spanishGoldenAgeNoiseReject', spanishGoldenAgeNoiseReject, text)) return false;
    if (themeKey === 'maps' && invokeNoiseGuard('antiqueMapsNoiseReject', antiqueMapsNoiseReject, text)) return false;
        if (themeKey === 'north_american' && invokeNoiseGuard('northAmericanIndigenousNoiseReject', northAmericanIndigenousNoiseReject, text)) return false;
    if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
        invokeNoiseGuard('mesoamericanPreColumbianNoiseReject', mesoamericanPreColumbianNoiseReject, text)) return false;
        if (themeKey === 'musical_instruments' && invokeNoiseGuard('musicalInstrumentsNoiseReject', musicalInstrumentsNoiseReject, text)) return false;
    if (themeKey === 'water_maritime' && invokeNoiseGuard('waterMaritimeNoiseReject', waterMaritimeNoiseReject, text)) return false;
    if (themeKey === 'love_courtship' && invokeNoiseGuard('loveCourtshipNoiseReject', loveCourtshipNoiseReject, text)) return false;
    if (themeKey === 'games_sports' && invokeNoiseGuard('gamesSportsNoiseReject', gamesSportsNoiseReject, text)) return false;
    if (themeKey === 'animals_in_art' && invokeNoiseGuard('animalsInArtNoiseReject', animalsInArtNoiseReject, text)) return false;
        if (themeKey === 'bauhaus' && invokeNoiseGuard('bauhausNoiseReject', bauhausNoiseReject, text)) return false;
        if (themeKey === 'anatomy' && invokeNoiseGuard('anatomyNoiseReject', anatomyNoiseReject, text)) return false;
        if (themeKey === 'arts_crafts' && invokeNoiseGuard('artsCraftsNoiseReject', artsCraftsNoiseReject, text)) return false;
        if (themeKey === 'north_american_folk_magic' && invokeNoiseGuard('northAmericanFolkMagicNoiseReject', northAmericanFolkMagicNoiseReject, text)) return false;
        if (themeKey === 'himalayan' && invokeNoiseGuard('himalayanNoiseReject', himalayanNoiseReject, text)) return false;
        if (themeKey === 'southeast_asian' && invokeNoiseGuard('southeastAsianArtNoiseReject', southeastAsianArtNoiseReject, text)) return false;
        if (themeKey === 'korean' && invokeNoiseGuard('koreanArtNoiseReject', koreanArtNoiseReject, text)) return false;
        if (themeKey === 'mughal' && invokeNoiseGuard('mughalArtNoiseReject', mughalArtNoiseReject, text)) return false;
        if (themeKey === 'central_asian' && invokeNoiseGuard('centralAsianNoiseReject', centralAsianNoiseReject, text)) return false;
        if (themeKey === 'eurasian_steppe' && invokeNoiseGuard('eurasianSteppeNoiseReject', eurasianSteppeNoiseReject, text)) return false;
        if (themeKey === 'japanese' && invokeNoiseGuard('japaneseArtNoiseReject', japaneseArtNoiseReject, text)) return false;
        if (themeKey === 'shinto' && invokeNoiseGuard('shintoNoiseReject', shintoNoiseReject, text)) return false;
        if (themeKey === 'chinese' && invokeNoiseGuard('chineseSacredTaoistNoiseReject', chineseSacredTaoistNoiseReject, text)) return false;
        if (occultClusterNoiseDrop(text)) return false;
        // Pacific/Oceanic noise guard: reject rows whose term-word hit is an ambiguous
        // geographic token that also refers to unrelated industrial or colonial contexts.
        // "kimberley" → South African diamond mine vs Australian Aboriginal rock art region.
        // "cook" → Captain Cook vs cooking/people named Cook (handled upstream, belt+braces).
        if (/\b(polynesian|melanesian|aboriginal|micronesian|aboriginal_pacific)\b/.test(themeKey)) {
          if (/\b(mine|mining|miner|engine\s+shaft|stope|kibble|winding\s+engine|headgear|shaft|south\s+africa|de\s+beers|diamond\s+mining)\b/i.test(text)) return false;
        }
        return true;
      }
    }
  }

  // Anchor word hit (OR, excluding generic art vocabulary)
  var are = getAnchorRe(themeKey);
  if (are && are.test(text)) {
    if (themeKey === 'astrology' && invokeNoiseGuard('astrologyNoiseReject', astrologyNoiseReject, text)) return false;
    if (themeKey === 'church_of_satan' && invokeNoiseGuard('churchOfSatanNoiseReject', churchOfSatanNoiseReject, text)) return false;
    if (themeKey === 'freemasonry' && invokeNoiseGuard('freemasonryNoiseReject', freemasonryNoiseReject, text)) return false;
    if (themeKey === 'witchcraft' && invokeNoiseGuard('witchcraftNoiseReject', witchcraftNoiseReject, text)) return false;
    if (themeKey === 'divination' && invokeNoiseGuard('motion_tarotNoiseReject', divinationNoiseReject, text)) return false;
    if (themeKey === 'grimoires' && invokeNoiseGuard('grimoiresNoiseReject', grimoiresNoiseReject, text)) return false;
    if (themeKey === 'hermetic' && invokeNoiseGuard('hermeticNoiseReject', hermeticNoiseReject, text)) return false;
    if (themeKey === 'alchemy' && invokeNoiseGuard('alchemyNoiseReject', alchemyNoiseReject, text)) return false;
    if (themeKey === 'surrealism_expanded' && invokeNoiseGuard('surrealismNoiseReject', surrealismNoiseReject, text)) return false;
    if (themeKey === 'bestiaries' && invokeNoiseGuard('bestiariesHerbalsNoiseReject', bestiariesHerbalsNoiseReject, text)) return false;
    if (themeKey === 'monsters' && invokeNoiseGuard('monstersNoiseReject', monstersNoiseReject, text)) return false;
    if (themeKey === 'ancient_egypt' && invokeNoiseGuard('ancientEgyptNoiseReject', ancientEgyptNoiseReject, text)) return false;
    if (themeKey === 'ancient_greek' && invokeNoiseGuard('ancientGreekNoiseReject', ancientGreekNoiseReject, text)) return false;
    if (themeKey === 'ancient_roman' && invokeNoiseGuard('ancientRomanNoiseReject', ancientRomanNoiseReject, text)) return false;
    if (themeKey === 'gnostic' && invokeNoiseGuard('gnosticMysteryNoiseReject', gnosticMysteryNoiseReject, text)) return false;
    if (themeKey === 'persian' && invokeNoiseGuard('persianZoroastrianNoiseReject', persianZoroastrianNoiseReject, text)) return false;
    if ((themeKey === 'slavic' || themeKey === 'slavic_mythology') && invokeNoiseGuard('slavicPreChristianNoiseReject', slavicPreChristianNoiseReject, text)) return false;
    if ((themeKey === 'norse_mythology' || themeKey === 'norse') && invokeNoiseGuard('norseMythologyNoiseReject', norseMythologyNoiseReject, text)) return false;
    if (themeKey === 'faerie_art' && invokeNoiseGuard('faerieArtNoiseReject', faerieArtNoiseReject, text)) return false;
    if (themeKey === 'engraving' && invokeNoiseGuard('engravingNoiseReject', engravingNoiseReject, text)) return false;
    if ((themeKey === 'jewish' || themeKey === 'hebrew_manuscripts') && invokeNoiseGuard('jewishManuscriptsNoiseReject', jewishManuscriptsNoiseReject, text)) return false;
    if (themeKey === 'medieval' && invokeNoiseGuard('medievalGothicNoiseReject', medievalGothicNoiseReject, text)) return false;
    if (themeKey === 'byzantine' && invokeNoiseGuard('byzantineOrthodoxNoiseReject', byzantineOrthodoxNoiseReject, text)) return false;
    if (themeKey === 'impressionism' && invokeNoiseGuard('impressionismNoiseReject', impressionismNoiseReject, text)) return false;
    if (themeKey === 'spanish_golden_age' && invokeNoiseGuard('spanishGoldenAgeNoiseReject', spanishGoldenAgeNoiseReject, text)) return false;
    if (themeKey === 'maps' && invokeNoiseGuard('antiqueMapsNoiseReject', antiqueMapsNoiseReject, text)) return false;
    if (themeKey === 'north_american' && invokeNoiseGuard('northAmericanIndigenousNoiseReject', northAmericanIndigenousNoiseReject, text)) return false;
    if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
        invokeNoiseGuard('mesoamericanPreColumbianNoiseReject', mesoamericanPreColumbianNoiseReject, text)) return false;
    if (themeKey === 'musical_instruments' && invokeNoiseGuard('musicalInstrumentsNoiseReject', musicalInstrumentsNoiseReject, text)) return false;
    if (themeKey === 'water_maritime' && invokeNoiseGuard('waterMaritimeNoiseReject', waterMaritimeNoiseReject, text)) return false;
    if (themeKey === 'love_courtship' && invokeNoiseGuard('loveCourtshipNoiseReject', loveCourtshipNoiseReject, text)) return false;
    if (themeKey === 'games_sports' && invokeNoiseGuard('gamesSportsNoiseReject', gamesSportsNoiseReject, text)) return false;
    if (themeKey === 'animals_in_art' && invokeNoiseGuard('animalsInArtNoiseReject', animalsInArtNoiseReject, text)) return false;
    if (themeKey === 'bauhaus' && invokeNoiseGuard('bauhausNoiseReject', bauhausNoiseReject, text)) return false;
    if (themeKey === 'anatomy' && invokeNoiseGuard('anatomyNoiseReject', anatomyNoiseReject, text)) return false;
    if (themeKey === 'arts_crafts' && invokeNoiseGuard('artsCraftsNoiseReject', artsCraftsNoiseReject, text)) return false;
    if (themeKey === 'north_american_folk_magic' && invokeNoiseGuard('northAmericanFolkMagicNoiseReject', northAmericanFolkMagicNoiseReject, text)) return false;
    if (themeKey === 'himalayan' && invokeNoiseGuard('himalayanNoiseReject', himalayanNoiseReject, text)) return false;
    if (themeKey === 'southeast_asian' && invokeNoiseGuard('southeastAsianArtNoiseReject', southeastAsianArtNoiseReject, text)) return false;
    if (themeKey === 'korean' && invokeNoiseGuard('koreanArtNoiseReject', koreanArtNoiseReject, text)) return false;
    if (themeKey === 'mughal' && invokeNoiseGuard('mughalArtNoiseReject', mughalArtNoiseReject, text)) return false;
    if (themeKey === 'central_asian' && invokeNoiseGuard('centralAsianNoiseReject', centralAsianNoiseReject, text)) return false;
    if (themeKey === 'eurasian_steppe' && invokeNoiseGuard('eurasianSteppeNoiseReject', eurasianSteppeNoiseReject, text)) return false;
    if (themeKey === 'japanese' && invokeNoiseGuard('japaneseArtNoiseReject', japaneseArtNoiseReject, text)) return false;
    if (themeKey === 'shinto' && invokeNoiseGuard('shintoNoiseReject', shintoNoiseReject, text)) return false;
    if (themeKey === 'chinese' && invokeNoiseGuard('chineseSacredTaoistNoiseReject', chineseSacredTaoistNoiseReject, text)) return false;
    if (occultClusterNoiseDrop(text)) return false;
    return true;
  }

  return false;
}

/**
 * Multi-archive P1 skipRelevance: when no query token appears in row text, accept if both the term
 * and the row match theme vocabulary from MUST_MATCH / THEME_ANCHORS (same sources as isRelevant).
 * If the row only matches anchors (not MUST), require a MUST hit on the query so anchor-only queries
 * cannot unlock weak metadata. Still subject to universalWeakMetadataReject + BAD_* upstream.
 */
function skipRelGlossaryBridgeRescue(themeKey, term, textBlobLower, weakMetaText) {
  if (!themeKey || !term) return false;
  var tq = String(term).trim().toLowerCase();
  if (tq.length < 6) return false;
  if (universalWeakMetadataReject(weakMetaText, themeKey)) return false;
  if ((themeKey === 'mesoamerican' || themeKey === 'mesoamerican_expanded') &&
      mesoamericanPreColumbianNoiseReject(weakMetaText)) return false;

  var mustRe = getMustMatchRe(themeKey);
  var anchorRe = getAnchorRe(themeKey);

  if (!mustRe) {
    if (!anchorRe) return false;
    return anchorRe.test(tq) && anchorRe.test(textBlobLower);
  }

  var qMust = mustRe.test(tq);
  var qAnch = anchorRe && anchorRe.test(tq);
  if (!qMust && !qAnch) return false;

  var bMust = mustRe.test(textBlobLower);
  var bAnch = anchorRe && anchorRe.test(textBlobLower);
  if (!bMust && !bAnch) return false;

  if (bAnch && !bMust && !qMust) return false;

  return true;
}

module.exports = {
  ...filters,
  TERM_WORD_MIN5_SKIP,
  OCEANIA_TERM_LEN4,
  len4TermAllowed,
  esc,
  getMustMatchRe,
  getAnchorRe,
  skipRelGlossaryBridgeRescue,
  isRelevant,
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
  divinationNoiseReject,
  grimoiresNoiseReject,
  hermeticNoiseReject,
  ancientEgyptNoiseReject,
  ancientGreekNoiseReject,
  ancientRomanNoiseReject,
  gnosticMysteryNoiseReject,
  persianZoroastrianNoiseReject,
  slavicPreChristianNoiseReject,
  norseMythologyNoiseReject,
  universalWeakMetadataReject,
  occultRevivalClusterNoiseReject,
  faerieArtNoiseReject,
  calimaNoiseReject,
  alchemyNoiseReject,
  surrealismNoiseReject,
  bestiariesHerbalsNoiseReject,
  monstersNoiseReject,
  engravingNoiseReject,
  northAmericanIndigenousNoiseReject,
  mesoamericanPreColumbianNoiseReject,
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
  pacificOceaniaGeographyNoiseReject,
};
