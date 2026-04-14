'use strict';

const { THEMES } = require('../../config/themes');

/** Words that are not “subject” signal for Europeana / museum tag-only rows */
var GENERIC_CATALOG_WORD = new Set([
  'photograph', 'photographs', 'photography', 'fotografi', 'påsiktsbild', 'pasiktsbild', 'bilder', 'unknown', 'okänd', 'okand',
  'sculpture', 'sculptur', 'skulptur', 'figur', 'figurine', 'fetisch', 'fetish', 'affisch', 'netsuke', 'gravhydda', 'portrait',
  'oil', 'canvas', 'paper', 'print', 'engraving', 'etching', 'album', 'panel', 'fragment', 'study', 'game', 'spel', 'domino',
  'museum', 'collection', 'object', 'described', 'vintage', 'glass', 'plate', 'negative', 'tvillingfetisch',
]);

// ── Positive alternations (compiled once; grouped for review — joins preserve legacy behavior) ──
var ASTROLOGY_POSITIVE_PARTS = [
  'zodiac|horoscope|astrolab|planisphere|constellation',
  // Bare “astrology / astrological / astrologer” — Wellcome + many IIIF titles use this; the old list only had
  // “astrolab…” so strong manuscript rows failed the final positive gate and were dropped as noise (pool 0).
  '\\bastrolog(?:y|ical|er)?\\b',
  'jyotish|jyotisha|navagraha|nakshatra|\\bkarka\\b|vedic astrology|indian astrology|rāśi|\\brashi\\b',
  'celestial (chart|map|globe|sphere|atlas)',
  'star (chart|atlas|map)',
  'tycho brahe|uranienborg|sternzeichen|geomantic|melothesia|homo signorum|zodiac man',
  'calendar page for (january|february|march|april|may|june|july|august|september|october|november|december)',
  'book of hours.*calendar|mortuary figures.*zodiac|nine luminaries|seven stars',
  'hour of the (rat|ox|tiger|rabbit|dragon|snake|horse|goat|sheep|monkey|rooster|dog|pig)',
  '12 signs of the zodiac|twelve signs',
  'albumasar|ptolemy|kepler|copernicus|galileo|armillary|volvelle|ephemeris|orrery|christian astrology|treatise of astrology|sacrobosco',
  'babylonian astronomy|chaldean|al-sufi|aratus|manilius|hyginus|oronce fine|phaenomena|mul apin|enuma anu',
  'clavius.*sphaer|de sphaera|apian.*astronomicum|brahe|piranesi.*zodiac|deutsche fotothek.*stern|viscera.*zodiac',
  'orion\\.',
  'eclipse|lunar node|kalenderstav|arabic geomantic|zodiac wheel|iskandar|book of birth|navagraha|navagrahas|nine planets|jupiter and signs|tierkreiszeichen|sphaera mundi|burritt|geography of the heavens|firmaments of the universe|e-series tarocchi|tarocchi.*firmament|wellcome.*zodiac|text and astrolabe|golden number.*moon|medieval calendar.*horoscope',
  // Museum metadata often says “astronomy / astronomical” without “zodiac” — theme label is Astrology & Astronomical Art.
  '\\bastronom(?:ical|y)\\s+(?:illustration|diagram|engraving|print|plate|drawing|chart|atlas|manuscript|table|instrument|model|painting|watercolour|watercolor|mezzotint|lithograph|observation|work|treatise)\\b',
  '\\bastronomical art\\b|\\bcelestial cartograph|history of astronomy|science of astronomy|\\bstar (atlas|map)\\b|\\bsky atlas\\b|\\bobservatory\\b.{0,100}\\b(plate|engraving|print|drawing|illustration|view|interior|exterior|building)\\b',
];
var _astrologyPositiveRe = new RegExp(ASTROLOGY_POSITIVE_PARTS.join('|'), 'i');

var EGYPT_POSITIVE_PARTS = [
  'pharaoh|pharaonic|book of the dead|book of dead|amduat|weighing of the heart|psychostasis|deir el|valley of the kings|valley of kings|karnak|karnac|luxor temple|abu simbel|saqqara|giza pyramid|great sphinx|necropolis|mastaba|canopic|ushabti|shabti|cartonnage|mummy case|coffin.*egypt|sarcophagus.*egypt|false door|false-door|tomb (of |chapel)|tomb relief',
  'tutankhamun|tutankhamen|hatshepsut|ramesses|ramses|amenhotep|akhenaten|nefertiti|thutmose|amenemhat|senusret|snefru|khufu|khafre|menkaure|narmer|hieroglyph|egyptian hieroglyph|department of egyptian|egyptian art|antiquit[ée]s [ée]gyptiennes|ägyptisch|egyptisch|egizio|egyptology',
  'reign of|dynasty|old kingdom|middle kingdom|new kingdom|late period|ptolemaic|third intermediate|heqanakht|nebamun|menna|ramose|foundation deposit|embalming cache|teti|\\bpepi\\b|senwosret|montuhotep|mentuhotep|puyemre|tt\\s*39|facsimile.*egypt',
  '\\bca\\.?\\s*\\d{3,4}\\s*[-–]\\s*\\d{0,4}\\s*b\\.?\\s*c\\.|\\bca\\.?\\s*\\d{3,4}\\s*b\\.?\\s*c\\.|\\bb\\.?\\s*c\\.?\\s*\\d{3,4}|\\bbce\\b|\\d{1,4}\\s*a\\.?\\s*h\\.?\\s*\\/\\s*\\d',
  '\\begypt\\b|\\begyptian\\b|\\bosiris\\b|\\bhorus\\b|\\bisis\\b|\\banubis\\b|\\bnile\\b|\\bpyramid\\b|\\bsphinx\\b|\\bscarab\\b|\\bmummy\\b|\\bpapyrus\\b|\\bamun\\b|\\bthoth\\b|\\bhathor\\b|\\bsekhmet\\b|\\bbastet\\b|\\bptah\\b|\\bnut\\b|\\bgeb\\b|\\bcleopatra\\b|\\bcartouche\\b|\\bobelisk\\b|\\bptolem\\b|\\bra\\b|\\begyptian gods?\\b|\\bgods? of egypt\\b',
];
var _egyptPositiveRe = new RegExp(EGYPT_POSITIVE_PARTS.join('|'), 'i');

var GREEK_POSITIVE_PARTS = [
  '\\btetradrachm\\b|\\bobol of\\b|\\bstater\\b.*\\b(bc|bce|b\\.?\\s*c\\.?)\\b',
  '\\b5th centur|\\b4th centur|\\b6th centur|\\barchaic greek|\\bclassical greek|\\bhellenistic period|\\battic\\b',
  '\\bblack[- ]figure\\b|\\bred[- ]figure\\b|\\bwhite ground\\b|\\bkylix\\b|\\bkrater\\b|\\bamphora\\b|\\bhydria\\b|\\blekythos\\b|\\baryballos\\b|\\boinochoe\\b',
  '\\bparthenon\\b|\\bacropolis\\b|\\bdelphi\\b|\\bolympia\\b|\\bgreek vase\\b|\\bvase painting\\b|\\bpaestum\\b|\\bmetopes?\\b|\\bancient athens\\b|\\bagora of athens\\b|\\bepidaur|\\bmycenae\\b|\\btiryns\\b|\\bminoan\\b|\\blinear b\\b|\\bfrom attica\\b|\\battic red\\b|\\bapulian\\b|\\bcorinthian black\\b',
];
var _greekPositiveRe = new RegExp(GREEK_POSITIVE_PARTS.join('|'), 'i');

var GNOSTIC_POSITIVE_PARTS = [
  'nag hammadi|pistis sophia|valentinian|valentinus|abraxas|demiurge|\\barchon|manichae|mandaean|sethian|ophite|gospel of thomas|gospel of judas|gospel of philip',
  'mithraic|mithras|tauroctony|mithraeum|eleusin|eleusis|dionysian mysteries|bacchic mystery|thiassos|sabazios|yazidi|yezidi',
  'voces magicae|defixio|yaldabaoth|ialdabaoth|lion[-\\s]faced|lion faced|barbelo|pleroma|kenoma|ogdoad|hebdomad|thunder perfect mind|apocryphon of john|gnostic gem|magical gem',
  'orpheus|orphic tablet|corpus hermetic|hermetic treatise|chthonic cult|mystery initiation',
];
var _gnosticPositiveRe = new RegExp(GNOSTIC_POSITIVE_PARTS.join('|'), 'i');

function hasPersianCultureSignal(s) {
  return /(parsi|parsee|zoroastrian|avesta|faravahar|achaemenid|achaemenian|sassanid|sasanian|persepolis|shahnameh|ferdowsi|ferdosi|qajar|safavid|timurid|isfahan|esfahan|tehran|yazd|fire temple|tower of silence|dakhma|ahura mazda|anahita|mithra|magian|media persia|\biran\b|\bpersia\b|\bpersians?\b|persian miniature|persian art|elamite|parthian|ourmiah|urmiah|tabriz|shiraz|meshhed|mashhad|bisotun|behistun|khusrow|khosrow|rustam|sohrab|cyrus the great|darius i\b|xerxes|\bmirza\b|parsees|zoroast)/i.test(s);
}

function hasRomanCultureSignal(s) {
  return /(roman\s+(fresco|mosaic|sarcophagus|relief|coin|amphora|bronze|marble|portrait|bust|sculpture|villa|legion|army|soldier|emperor|republic|gladiator|forum|temple|bath|amphitheatre|votive|lamp|pottery|frieze|column|arch|aqueduct|funerary|tombstone|epitaph|intaglio|cameo|glass|sigillata|provincial|military)|pompeii|herculaneum|ostia\s+antica|leptis\s+magna|palmyra|trajan|hadrian|augustus\b|julius\s+caesar|cicero\b|nero\b|caracalla|antonine|julio.?claudian|flavian|severan|tetrarch|late\s+antique|ancient\s+rome|fayum|ara\s+pacis|pantheon\b|colosseum|coliseum|capitoline|arch\s+of|column\s+of)/i.test(s);
}

function hasSlavicMythFolkSignal(s) {
  return /(baba yaga|kosche|koshche|firebird|zhar ptitsa|\bleshy\b|\blesnik\b|rusalka|domovoi|perun|veles|mokosh|mokosz|bylina|bogatyr|ilya murom|alyosha popovich|morana|marzanna|kupala|kupała|dziady|slavic myth|slavic folklore|russian folklore|lubok|bilibin|vasnetsov.*(koshche|ivan|bogatyr|knight|firebird|alyosha|volga|three)|mikulas ales|mikol[aá][sš] ale[šs]|ale[šs].*zalov|zalov.*morana|je[cz] sl|legend.*slav|chernobog|rodnovery|volkhv)/i.test(s);
}

function hasNorseMythContext(s) {
  return /(norse|nordic|viking|icelandic|scandinavian|edd\b|poetic edda|prose edda|yggdrasil|asgard|midgard|bifrost|ragnarok|ragnarök|valkyrie|einherjar|völsung|volsung|nibelung|skald|saga|snorri|sturluson|heimskringla|norse god|norse myth|germanic myth|teutonic myth|heimdall|fenrir|mjolnir|mjölnir|jörmungandr|jormungandr|baldur|baldr|freyja|freya|gungnir|gjallarhorn|bifrost bridge|wagner.*ring|der ring des nibelungen|götterdämmerung|götterdaemmerung|rheingold|walküre|walkure|brünnhilde|brunnhilde|sigurd|brynhild|volsunga)/i.test(s);
}

/**
 * Universal light tightening for any themed row: thin Europeana keyword rows, Portable Antiquities
 * bulk archaeology on esoteric/myth themes, etc. Does not run on themes with no MUST_MATCH (handled in isRelevant).
 * @returns {boolean} true → drop row
 */
function universalWeakMetadataReject(text, themeKey) {
  if (!text || !String(text).trim()) return true;
  var t = String(text).toLowerCase();
  var grp = themeKey && THEMES[themeKey] && THEMES[themeKey].group;
  var blockPasForGroup = grp && /ESOTERIC & OCCULT|MYTHOLOGY & SYMBOLISM|RITUAL & EPHEMERA|FOLK MAGIC|SHAMANISM|ABRAHAMIC RELIGIONS|MANUSCRIPTS & BOOKS|NATURAL & SCIENTIFIC|PRINTMAKING & GRAPHIC/i.test(grp)
    && !/^ANCIENT & CLASSICAL|^PREHISTORIC|^ARMOUR|^COINS|^METALWORK|^NUMISMATIC/i.test(grp);

  if (blockPasForGroup) {
    var esotericOccultRescue = /\b(hermetic|alchem|tarot|astrolog|divination|occult|magi|grimoire|esoteric|manuscript|illuminated|emblem|symbol|myth|zodiac|horoscope|fortune|oracle|sibyl|spiritual|kabbalah|theosoph|geomantic|cartomancy|palmistry|sigil|talisman|prophecy|scrying|amulet|\bcharm\b|magical)\b/i.test(t);
    if (/\bportable antiquities scheme\b/i.test(t) || /\bfinds\.org\.uk\b/i.test(t)) {
      // Omit "unknown" as a period token — it matches benign "Unknown artist" Europeana rows.
      var pasPeriod = /\b(roman|iron age|medieval|mesolithic|post medieval|early medieval|viking|anglo-saxon|bronze age)\b/i.test(t);
      if (pasPeriod && !esotericOccultRescue) return true;
    }
    // Europeana partners often mirror PAS-style titles without naming the scheme.
    if (!esotericOccultRescue && t.length < 320 &&
        /\b(early medieval|post medieval|iron age|bronze age|mesolithic|roman)\b/i.test(t) &&
        /\b(helmet|palstave|axehead|socketed|coin hoard|rear charge rifle|skillet|bridle|pendant|brooch|strap end|mount|fitting|rifle|finger ring|seal matrix|ampulla|crotal|thimble|buckle|clasp|ferrule|harness fitting|stud|disc brooch|clench bolt)\b/i.test(t)) return true;
    var trimmed = String(text).trim();
    if (trimmed.length < 95 && trimmed.length > 8 && /^[A-Z0-9][A-Z0-9\s\.,\-]{6,90}$/.test(trimmed) && !/[a-z]/.test(trimmed)) {
      if (/\b(ROMAN|IRON AGE|MEDIEVAL|MESOLITHIC|POST MEDIEVAL|EARLY MEDIEVAL|VIKING|ANGLO-SAXON|BRONZE AGE)\b/.test(trimmed) &&
          /\b(BEAD|BROOCH|KNIFE|SCRAPER|TOILET|RING|FINGER\s+RING|MOUNT|FITTING|CHAPE|BADGE|ARTICLE|TOOL|CART|WHORL|SPINDLE|VESSEL|SPEARHEAD|STRAP|HELMET|PALSTAVE|AXEHEAD|SOCKETED|SKILLET|RIFLE|BRIDLE|PENDANT|COIN\s+HOARD|HOARD|SEAL|SEAL\s+MATRIX|MATRIX|AMPULLA|TOKEN|CROTAL|THIMBLE|PURSE|BELL|BUCKLE|CLASP|FERRULE|BUTTON|PADLOCK|TWEEZERS|FORCEPS|PUNCH|AWLHEAD|CLENCH\s+BOLT|STUD|DISC|RIVET|HARNESS)\b/.test(trimmed) &&
          !/\b(HERMETIC|ALCHEM|TAROT|ASTROLOG|DIVINATION|OCCULT)/.test(trimmed)) return true;
    }
  }

  var compact = t.replace(/\s+/g, ' ').trim();
  if (compact.length < 95 && /^[\s,;]*(?:fotografi|photograph|photographs|påsiktsbild|pasiktsbild|bilder|affisch|skulptur|figur|sculpture|spel|domino|game|netsuke|gravhydda|unknown|okänd|okand|tvillingfetisch|fetisch|fetish)[\s,;]*$/i.test(compact)) return true;

  if (t.length < 160 && (/,/.test(t) || t.split(/\s+/).length <= 10)) {
    var words = t.replace(/[^a-z0-9æøåäöü]+/gi, ' ').split(/\s+/).filter(Boolean);
    var meaningful = words.filter(function(w) {
      return w.length >= 5 && !GENERIC_CATALOG_WORD.has(w);
    });
    if (meaningful.length < 2 && /^(fotografi|photograph|skulptur|figur|sculpture|spel|domino|game|netsuke|bilder|påsiktsbild|gravhydda|unknown|okänd)/i.test(t)) return true;
  }

  return false;
}

function astrologyNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // "Regulus" — keep only star/constellation context; reject Roman general, ship, street, bird, French tragedy
  if (/\bregulus\b/i.test(t)) {
    if (/(constellation|leo|alpha leonis|fixed star|ecliptic|heart of (the )?lion|celestial (sphere|longitude)).*\bregulus\b|\bregulus\b.*(constellation|leo\b|star\b|α|alpha leonis|ecliptic|lion)/i.test(t)) return false;
    if (/\b(marcus atilius|atilius regulus|attilius regulus|regulus in der tonne|regulus i tønden|in der tonne|in der tonn|porträt des.*regulus|atilius regulus|dræber en serpent|serpent i afrika|bostadshus regulus|ångfartyget regulus|regulus borås|regulus av reval|regulus pr|data\.europeana\.eu\/agent)\b/i.test(t)) return true;
    if (/\bregulus regulus\b/i.test(t)) return true;
    if (/\bkungsfågel|biotop.*regulus|regulus.*kungsfågel/i.test(t)) return true;
    if (/\b(ss|steamship|ångfartyg|fartyg)\b.*\bregulus\b|\bregulus\b.*\b(ss|steamship)\b/i.test(t)) return true;
    if (/\brégulus\b/i.test(t) && /\b(tragédie|trois actes|théâtre français|représentée)\b/i.test(t)) return true;
  }

  // MUST_MATCH "sirius" (celestial) hits Swedish sports clubs (IK/IF Sirius) on Europeana/Finna.
  if (/\bsirius\b/.test(t)) {
    if (/\b(ik|if|fc|si)\s+sirius\b|sirius.{0,120}(bandy|bollnäs|fotboll|football|fotboll|hockey|water\s+polo|sport|ljusdal|hallsta|köping|skutskär|studenternas|pintsch|julius|aktiegesellschaft|technoseum|tändstick|matchstick|safety\s+match|uppsala-bild|värnamo|brothers|bröder)/i.test(t)) return true;
    if (/\b(siriusbröder|sirius-ljusdal|sirius-hallsta|sirius-köping|sirius-skutskär|ik\s+sirius|if\s+sirius)\b/i.test(t)) return true;
  }
  if (/\bnatal\b/i.test(t)) {
    var natalChartOk = /(chart|horoscope|birth chart|radix|natal chart|natal horoscope|astrolog)/i.test(t);
    if (!natalChartOk && /\b(south africa|geographicus|reclus|afr v\d|durban|atlas to illustrate)\b/i.test(t)) return true;
    if (!natalChartOk && /\bnatal\s+south\s+africa|south\s+africa.*\bnatal\b|\bafr\b.*\bnatal\b/i.test(t)) return true;
  }
  if (/\b(durban|gezicht op.*stadhuis)\b/i.test(t) &&
      !/(zodiac|celestial|constellation|astronom|astrolab|manuscript|atlas|chart|sphere|planisphere|horoscope|firmament|eclipse|star\s+map|sky\s+map)/i.test(t)) return true;

  // SMU / Lick tourist albums (not astronomical observation)
  if (/\b(lick observatory|smu libraries|digital collections\.smu)\b/i.test(t) && /\b(tourist|mexico|album|zacatecas|downing|giesecke|wes\b|ag2000)\b/i.test(t)) return true;

  // Open Library / BHL stubs — cover-only rows (URL is not in isRelevant text, so do not require “open library” in string)
  if (/\bhistorical book cover\b/i.test(t) && !/(zodiac|horoscope|astrolab|planisphere|celestial (chart|map|globe|sphere|atlas)|star (chart|atlas|map)|constellation|astrolog|uranometria|cellarius|harmonia macrocosmica|ptolemy|astronomical (chart|diagram|manuscript))/i.test(t)) return true;

  // Europeana “European Heritage Awards” — architecture / EU projects, not celestial art
  if (/\b(european heritage awards|europa nostra|heritage awards archive)\b/i.test(t)) return true;
  if (/\bproject leader:/i.test(t) && /\b(architect|engineer)\b/i.test(t) && !_astrologyPositiveRe.test(t)) return true;

  // Wikimedia / IA political photo dumps matched weak pool terms (e.g. old “revolution year”)
  if (/\b(internet archive book images|flickr commons.*internet archive)\b/i.test(t)) return true;
  if (/\b(october revolution|bolshevik|bolsheviks|russian revolution|soviet revolution|14 july revolution|journées de février|émeutiers|insurgé)\b/i.test(t) &&
      !/(zodiac|horoscope|astrolab|planisphere|celestial (chart|map|globe|sphere|atlas)|star (chart|atlas|map)|constellation|astrolog|medieval calendar.*moon|eclipse.*(manuscript|woodcut))/i.test(t)) return true;

  // Cartomancer / fortuneteller portraits — divination, not astronomical-illustration subject
  if (/\ble normand\b|marie[\-\s]?anne[\-\s]?adelaide[\-\s]?le[\-\s]?normand/i.test(t) &&
      !/(zodiac|horoscope|astrolab|planisphere|celestial (chart|map|globe)|star (chart|atlas|map)|constellation|astrolog|natal chart|birth chart)/i.test(t)) return true;

  // Classical myth / genre without celestial subject (often match weak "planetary" in MUST list)
  var hasAstroCtx = /(zodiac|celestial|constellation|horoscope|astrolog|astronom|astrolab|firmament|twelve signs|sphere mundi|tetrabiblos|planisphere|star (chart|atlas|map))/i.test(t);
  if (!hasAstroCtx) {
    if (/\b(without bacchus|bacchus and ceres|venus freezes)\b/i.test(t)) return true;
    if (/\b(pygmalion|venus in a shell|venus discovering|florence or venus|mars and venus)\b/i.test(t)) return true;
    if (/(vénus|venus).*astart|venus astart/i.test(t)) return true;
    if (/\bpleasures of the seasons\b/i.test(t)) return true;
    if (/\b(torso of a woman|venus discovering the dead adonis)\b/i.test(t)) return true;
    // Islamic manuscript rows surface on weak astrology queries (e.g. Arabic geomantic terms); drop if no celestial hook.
    if (/\b(qur'an|quran|qu\.ran)\b/i.test(t) && /\b(folio|manuscript)\b/i.test(t)) return true;
  }

  if (/\b(mortlake|acts of the apostles)\b/i.test(t)) return true;
  if (/\b(villa stati|frescoes from the villa stati)\b/i.test(t)) return true;
  if (/\bdaoist\b.*\bbuddhist\b|\bbuddhist\b.*\bdaoist\b/i.test(t) && /\b(album|leaf|procession)\b/i.test(t)) return true;

  // Internet Archive / Europeana text junk
  if (/\b(eggs collected|san francisco mountain|mearns, edgar)\b/i.test(t)) return true;
  if (/\brichard crashaw|complete works of richard\b/i.test(t)) return true;
  if (/\bgesammelte werke\b/i.test(t) && /\bmicroform|master negative\b/i.test(t)) return true;
  if (/\b(collin|heinrich joseph).*\b(gedichte|beigef)|beigef\.:.*collin\b/i.test(t)) return true;
  if (/\bfortepan\b/i.test(t) && /\b(publicista|pethő)\b/i.test(t)) return true;
  if (/\bheft mit abbildungen\b/i.test(t) && /\bhistorischer personen\b/i.test(t)) return true;

  // Civil engineering / tourism / Flickr noise
  if (/\b(forth bridge|inchgarvie|queensferry|railway construction|bridge construction|cantilever|span to be bridged|photograph of.*inchgarvie)\b/i.test(t)) return true;
  if (/\b(boiling water|field kitchen|wounded soldiers|just behind the line|mass production.*boiler)\b/i.test(t)) return true;
  if (/\b(cherry bounce|char-a-banc|tourin|little women|national library of ireland on the commons)\b/i.test(t) &&
      !/(zodiac|celestial|constellation|horoscope|astrolog|astronom|moon|star)/i.test(t)) return true;

  // Nordic glass museum metadata (Europeana) — weak matches
  if (/\b(flygsfors|gullaskruf|breviks glasbruk|glasbruk|kulturparken småland)\b/i.test(t) &&
      !/(zodiac|celestial|constellation|horoscope|astrolog|astronom|star|planet|stern|moon)/i.test(t)) return true;

  // Decorative four seasons prints (not zodiac)
  if (/\b(four seasons|the four seasons)\b.*\b(spring|summer|autumn|winter)\b/i.test(t) &&
      !/(zodiac|celestial|constellation|horoscope|planet|astrolog|moon phase|eclipse)/i.test(t)) return true;

  // Christian altarpieces / Last Judgment (not astronomy)
  if (/\b(last judgment|crucifixion)\b/i.test(t) && /\b(jan van eyck|van eyck)\b/i.test(t)) return true;

  // Society portraits without astronomical subject
  if (/\bvan dyck\b/i.test(t) && /\b(portrait|oil on canvas)\b/i.test(t)) return true;

  // Genre allegory without celestial subject
  if (/\ballegory of music\b/i.test(t)) return true;
  if (/\ballegory of (the )?time\b/i.test(t) && !/(zodiac|horoscope|astrolab|planisphere|celestial (chart|map|globe|sphere|atlas)|constellation|astrolog|star (chart|atlas|map))/i.test(t)) return true;

  // Scientific-astronomy portraits / plates without chart or divinatory astrology copy
  if (/\b(john frederick william herschel|julia margaret cameron).*\bastronom|astronom.*\b(herschel|cameron)\b/i.test(t) && !_astrologyPositiveRe.test(t)) return true;
  if (/\bthe astronomer\b/i.test(t) && /\b(lichfield|cameron)\b/i.test(t) && !_astrologyPositiveRe.test(t)) return true;

  // "Planetary" in opera, allegory, decor — MUST_MATCH is too broad
  if (/\bplanetary\b/i.test(t) && !/(zodiac|horoscope|astrolog|astrolab|planisphere|celestial (chart|map|globe|sphere|atlas)|star (chart|atlas|map)|constellation|sphere mundi|mundane astrology|planetary hour|planetary conjunction|tetrabiblos|medical astrology|melothesia|houses of heaven|ephemeris|volvelle|albumasar|ptolemy|kepler|copernicus|galileo|sacrobosco|almagest|nakshatra|jyotisha|vedic astrology)/i.test(t)) return true;

  // Bare comet / eclipse hits (news, nature photos) — keep only with historical-astro or chart signal
  if (/\bcomet\b/i.test(t) && !_astrologyPositiveRe.test(t) && !/(astronomical (chart|manuscript|table|diagram|engraving|print)|woodcut|broadside|medieval|early modern|prophecy|astrolog|zodiac|horoscope|celestial)/i.test(t)) return true;
  if (/\beclipse\b/i.test(t) && !_astrologyPositiveRe.test(t) && !/(astronomical (chart|manuscript|table|diagram)|astrolog|zodiac|horoscope|medieval|manuscript|prediction|celestial map|solar eclipse observation)/i.test(t)) return true;

  // Lick Observatory plates without historical celestial print / zodiac context
  if (/\blick observatory\b/i.test(t) && !/(zodiac|horoscope|astrolab|planisphere|star (chart|atlas|map)|constellation|astrolog|celestial (chart|map|atlas|globe)|tycho|brahe|uranometria|eclipse plate|astrophotograph)/i.test(t)) return true;

  // East Asian dragon/tiger screens — decorative (not zodiac cycle art)
  if (/\bdragon and tiger\b/i.test(t) && !/(zodiac|生肖|twelve signs|constellation|celestial|astrolog|hour of)/i.test(t)) return true;

  // Persian poetry / unrelated manuscript
  if (/\bmu'nis al-ahrar|jajarmi|free man.s companion\b/i.test(t)) return true;
  if (/\b(pair of manuscript covers|three deities|three hierarchs)\b/i.test(t) && /\bdistemper and gold on wood\b/i.test(t)) return true;

  // Wrong book matching "Partridge" / astrology author noise
  if (/\bspirit of partridge\b/i.test(t)) return true;

  // Pure land surveying (German collections)
  if (/\bvermessung mit spiegelinstrumenten\b/i.test(t)) return true;

  // Strong on-theme signal only (MUST_MATCH allows bare planetary / comet / eclipse / firmament noise).
  if (_astrologyPositiveRe.test(t)) return false;
  return true;
}

// Church of Satan: MUST/anchor use OR'd subwords (baphomet, satanic) so Met/IA match
// medieval Christian narrative Satan (temptation, Michael) and generic devil scenes.
// Keep: LaVey-era / institutional Satanism, Lévi Baphomet, standalone Baphomet, pre-LaVey diabolic/occult art.
function churchOfSatanNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (/(?:anton\s+)?lav[eé]y|laveyan|zeena(\s+lavey)?|satanic bible|church of satan|nine satanic statements|order of the trapezoid|satanic grotto|grotto master|black house|peter gilmore|magister gilmore|blanche barton|diane?\s+hegarty|sigil of baphomet|inverted pentagram|satanic witch|jayne mansfield|avon.*satanic|eliphas\s+l[eé]vi|eliphas\s+lévi|eliphas levi|l[eé]vi.*baphomet|lévi.*baphomet|levi.*baphomet|goat of mendes|dogme et rituel|walpurgisnacht.*satanic/i.test(t)) return false;

  var christianSatan = /(triumphant over satan|temptation of christ|saint michael|archangel michael|last judgment|last judgement|descent into hell|seven deadly|seven sins|christ.*devil|devil.*christ|devil.*rebuked|rebuking.*devil)/i;
  if (/\bbaphomet\b/i.test(t) && !christianSatan.test(t)) return false;

  if (/(witches\s+sabbath|witches'? sabbath|sabbat.*devil|black mass|devil pact|pact with the devil|selling\s+(the\s+)?soul|compactum.*diaboli|faust.*mephisto|mephistopheles|gilles de rais|bluebeard|satanic ritual|hans baldung.*witch|francisco goya.*sabat|goya.*aquelarre|aquelarre|sabbath.*witch|devil worship.*print|demonic possession.*illustrat|exorcism.*woodcut|hell mouth|mouth of hell)/i.test(t)) return false;

  // Milton / Paradise Lost book-cover stubs — Christian epic, not Church of Satan subject matter
  if (/\bparadise lost\b/i.test(t) && !/(lav[eé]y|laveyan|satanic bible|church of satan|baphomet|satanis|anticristo|laVey)/i.test(t)) return true;
  if (/\bmilton\b/i.test(t) && /\b(book cover|open library|cover art|historical book)\b/i.test(t) && !/(lav[eé]y|satanic|baphomet|church of satan)/i.test(t)) return true;

  return true;
}

/**
 * Freemasonry: MUST_MATCH "lodge" / "eye of providence" hits Indigenous councils, friendly orders, travel books, hunt gear.
 * @returns {boolean} true → drop row
 */
function freemasonryNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (/(freemason|masonic|masonry lodge|tracing board|square (and|&|\+) compass|compass (and|&|\+) square|hiram abiff|hiram abi|blazing star|mosaic pavement|\bjachin\b|\bboaz\b|scottish rite|york rite|royal arch|shriners|grand lodge|blue lodge|masonic apron|masonic cipher|masonic ritual|operative mason|speculative mason|morals and dogma|albert pike|jahbulon|cryptic rite|cryptic masonry|knights templar.*(mason|rite)|entered apprentice|fellowcraft|master mason)/i.test(t))
    return false;

  if (/\bmedicine lodge\b|\bmandan\b|\bbodmer\b|\bbison dance\b/i.test(t)) return true;
  if (/\b(moose lodge|loyal order of moose|independent order of forester|foresters'\s*home|ancient order of foresters)\b/i.test(t)) return true;
  if (/\bvoyage to (california|siberia)\b|\btent[\-\s]life in siberia\b/i.test(t)) return true;
  if (/\b(irish free state|governor[\-\s]general)\b/i.test(t) && /\bprocession\b/i.test(t)) return true;
  if (/\b(waterloo cup|hunting knife|hunting saw|epergne)\b/i.test(t)) return true;
  if (/\bcromwell\b/i.test(t) && /\b(bust|miniature|portrait)\b/i.test(t)) return true;

  return true;
}

/**
 * Witchcraft: thin decorative rows (netsuke) or bare "occult" / "magic" without witch subject.
 * @returns {boolean} true → drop row
 */
function witchcraftNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // --- "Sabbath" false positives: intercept before main keep-check ---
  // The bare word "sabbath" fires on: Jewish/Christian religious sabbath, military chapel
  // services, El Al aircraft resting on Saturday, and "Black Sabbath" the metal band.
  if (/\bsabbath\b/i.test(t)) {
    if (/\b(jewish sabbath|shabbat|remember the sabbath|seventh.?day|day of rest|chaplain|army rabbi|rabbi.*camp|welcome.*sabbath|celebrate.*sabbath|el al|boeing.*sabbath|sabbath.*boeing|aircraft resting|resting.*saturday|exodus.*20)\b/i.test(t)) return true;
    if (/\b(black sabbath|heavy metal|metal band|judas priest|led zeppelin|home of metal|birmingham.*metal|metal.*birmingham)\b/i.test(t)) return true;
  }

  // --- Photography of geographic feature "Witch Seat" (Vale of Neath) ---
  if (/\bwitch seat\b/i.test(t) && /\b(vale|neath|frith|photograph|landscape)\b/i.test(t)) return true;

  // --- Children's marionette toy ---
  if (/\bpelham puppets?\b/i.test(t)) return true;

  // Continental metadata + trial imagery often lack English "witch" (Europeana/BSB).
  if (/\b(witch\s*trial|hexe|hexen|hexenverfolg|hexenprozess|brujer[ií]a|stregheri|inquisition\b.*\b(witch|hex)|malefic|ducking stool|witch\s*finder|pendle|salem)\b/i.test(t))
    return false;
  if (/(witch|witchcraft|witches\b|witches'|sabbath|black mass|hex\b|curses?\b|grimoire|warlock|cauldron|broomstick|necromanc|sorcery|sorceress|sorcerer|maleficium|aquelarre|malleus maleficarum|folk magic|magic spell|devil compact|hans baldung.*witch|francisco goya.*sabat|goya.*aquelarre)/i.test(t))
    return false;
  if (/\bconjur/i.test(t) && /(devil|demon|spirit|spell)/i.test(t)) return false;

  if (/\b(netsuke|okimono)\b/i.test(t)) return true;
  if (/\boccult\b/i.test(t) && !/(witch|sabbath|spell|grimoire|demon|devil|conjur|curse|hex|necromanc|sorcery)/i.test(t)) return true;

  return true;
}

/**
 * Grimoires: reject generic devil / hell / demon imagery and unrelated decorative objects unless
 * there is strong manuscript, book, seal, talisman, or named-grimoire context.
 * @returns {boolean} true → drop row
 */
function grimoiresNoiseReject(text) {
  var t = String(text || '').toLowerCase();
  if (!t.trim()) return true;

  var strongGrimoire =
    /(grimoire|grimorium|lemeg?eton|lesser key of solomon|key of solomon|clavicula salomonis|ars goetia|ars notoria|ars almadel|ars paulina|sworn book|liber juratus|honorius|picatrix|heptameron|munich manual|munich handbook|book of abramelin|abramelin|book of shadows|magical text|magic[a-z]* manuscript|cipher manuscript|formulary|book\b|codex|folio|illumination|illuminated manuscript|seal[s]?\b|sigil[s]?\b|talisman[s]?\b|conjuration|evocation|pentacle|solomonic|goetic|necromanc)/i
      .test(t);
  if (strongGrimoire) return false;

  if (/(devil|demon|demonic|lucifer|satan|fallen angel|fallen angels|hell|inferno|mephistopheles|baphomet|temptation of christ|saint michael|archangel michael|last judgment|last judgement|harrowing of hell|mouth of hell)/i.test(t)) {
    return true;
  }

  if (/\b(bowl|vase|plate|dish|apron|poster|cave|bridge|hat|photograph|landscape|portrait|untitled)\b/i.test(t)) {
    return true;
  }

  return true;
}

/**
 * Hermeticism: MUST_MATCH "hermetic" and anchors like "manuscript" / "philosophy" / "above"+"below"
 * admit PAS archaeology, Blake Job plates, contemporary "as above so below", and generic crucifixions.
 * @returns {boolean} true → drop row
 */
function hermeticNoiseReject(text) {
  var raw = String(text || '');
  var t = raw.toLowerCase();
  if (!t.trim()) return true;

  if (/(corpus hermeticum|corpus hermetic\b|\bhermetica\b|tabula smaragdina|emerald tablet|poimandres|\bpimander\b|divine pymander|asclepius.{0,40}hermetic|hermes trismeg|trismegistus|marsilio ficino|\bficino\b|pico della mirandola|agrippa|de occulta philosophia|john dee|monas hieroglyphica|\bkircher\b|giordano bruno.{0,30}hermet|prisca theologia|lazzarelli|\bkybalion\b|wellcome.{0,20}hermet|mercurius philosophorum|reuchlin|chaldaean oracles|hermetica stobaeus)/i.test(t))
    return false;
  if (/(splendor solis|salomon trismosin|trismosin|hermetic androgyne|vase of hermes|rosarium philosophorum|turba philosophorum|lion devouring the sun.{0,40}rosary of the philosopher|explication des.{0,20}caract[eè]res.{0,20}chym|monas hieroglyphica.{0,30}dee|robert fludd|\bfludd\b|utriusque cosmi|ripley scroll|mutus liber|athanor|alembic|lapis philosophorum|philosopher\s+stone)/i.test(t))
    return false;

  if (/\bportable antiquities scheme\b/i.test(t) || /\bfinds\.org\.uk\b/i.test(t)) return true;

  if (/bik van der pol|elements of composition.{0,60}above.{0,20}below|global contemporary|offset lithograph/i.test(t)) return true;
  if (/as above.{0,50}so below|as above,\s*so below/i.test(t)) {
    if (!/(manuscript|engrav|woodcut|illuminated|1[45]\d{2}|16th cent|15th cent|17th cent|renaissance|emblem|splendor|wellcome|corpus|ficino|trismeg|tablet|poimandres)/i.test(t)) return true;
  }

  if (/william blake|\bblake\b/.test(t) && /\b(job|morning stars|sang together|sons of god shouted)\b/i.test(t)) return true;
  if (/(albrecht dürer|albrecht duerer|\bdürer\b|\bduerer\b)/i.test(t) && /\bcrucifixion\b/i.test(t)) return true;

  if (/museum of far eastern|far eastern antiquities|mediterranean and near eastern antiquities/i.test(t) && /\b(kim so chu|wol son|lekythos)\b/i.test(t)) return true;
  if (/\brear charge rifle\b|army museum|\bfm\/1832\b/i.test(t)) return true;

  if (/\bmanuscript\b/i.test(t) && /(medieval science|viridarium|garden of knowledge|encyclopaed|encycloped)/i.test(t) && !/(hermet|alchem|chym|corpus|poimandres|ficino|agrippa|tabula|smaragd|trismeg|emblem.*book|lapis|athanor)/i.test(t)) return true;

  if (/\bphilosophy\b/i.test(t) && !/(hermet|alchem|chym|corpus|poimandres|ficino|agrippa|neoplaton|trismeg|occulta philosophia|prisca|emerald|tabula|smaragd)/i.test(t)) {
    if (/\b(crucifixion|woodcut|engraving).{0,80}(european|german|italian)|when the.{0,20}morning stars/i.test(t)) return true;
  }

  if (/\bcrucifixion\b/i.test(t) && !/(hermet|alchem|chym|emblem|occult|mystic|trismeg|corpus|poimandres|lapis|athanor|rosarium|splendor)/i.test(t)) {
    if (/\b(woodcut|engraving|european art)\b/i.test(t)) return true;
  }

  return false;
}

// Alchemy: anchor tokens like "atalanta" / "philosopher" match mythological art and generic titles;
// Europeana often returns biology binomials on weak "chemistry" hits; IA returns many shells of the same catalog record.
function alchemyNoiseReject(text) {
  var t = (text || '').toLowerCase();
  // Greek myth / genre painting — not Michael Maier's Atalanta Fugiens
  if (/\batalanta\b/i.test(t)) {
    if (/(fugiens|michael maier|maier.*emblem|emblem.*maier|musaeum hermetic|chymic|chymical|alchem|philosophorum)/i.test(t)) return false;
    if (/\bmeleager\b/i.test(t) || /\bjudgment of paris\b/i.test(t) || /\brubens\b.*\batalanta\b/i.test(t)) return true;
  }
  // "Philosopher" from anchor "philosopher stone" matches Corot, Zen koan, etc.
  if (/\bphilosopher/i.test(t)) {
    if (/\bphilosopher\s+stone|stone\s+of\s+the\s+philosopher|lapis\s+philosophorum/i.test(t)) return false;
    if (/\bphilosopher'?s?\s+retreat\b/i.test(t)) return true;
    if (/\b(zen koan|aqueduct|family christian almanac|ajax in the grave|wolf and fox hunt|sarcophagus lid)\b/i.test(t)) return true;
  }
  // Europeana biology / taxonomy noise
  if (/\b(eugenia|tibouchina|solanum|cyrtandra)\s+[a-z][a-z-]+\s+/i.test(t) && /\b(dc\.|l\.|aubl\.|dunal|kunth|clarke|amshoff|mcvaugh)\b/i.test(t)) return true;
  if (/\bchemistry:\s*various types of furnace\b/i.test(t) && !/(alchem|chymic|hermetic|athanor|alembic|laboratory|distillation)/i.test(t)) return true;
  // Tarocchi playing-card series — not alchemical emblem tracts
  if (/\btarocchi\b/i.test(t) && /\b(cosmic principles|series b)\b/i.test(t) && !/(alchem|hermet|emblem.*book|atwood)/i.test(t)) return true;
  // Religious genre with no alchemical hook
  if (/\bthe blessed mother\b/i.test(t) && !/(alchem|chym|hermet|emblem|lapis|athanor|laboratory)/i.test(t)) return true;
  // Numismatics / medals mis-tagged
  if (/\bmarca:\s*sigla monet|reversul:|aversul:|legenda aversului\b/i.test(t)) return true;
  return false;
}

/**
 * Ancient Egyptian: multi-archive bucket path skips isRelevant(); MUST_MATCH tokens like "papyrus" / "ra"
 * match European prints, biblical scenes, and museum gallery photos. Reject obvious non-pharaonic junk
 * when no strong Egyptology / pharaonic context is present.
 * @returns {boolean} true → drop row
 */
function ancientEgyptNoiseReject(text) {
  var t = (text || '').toLowerCase();
  // Reject obvious European / wrong-culture hits FIRST — MUST_MATCH "pharaoh"/"papyrus" still matches
  // Victorian biblical scenes and print catalog noise.
  if (/alma[- ]?tadema|lawrence alma/i.test(t)) return true;
  if (/\bel greco\b|domenikos theotokopoulos|doménikos theotokópoulos/i.test(t)) return true;
  if (/\bpetrus christus\b/i.test(t)) return true;
  if (/\bpoussin\b|nicolas poussin\b/i.test(t)) return true;
  if (/\bgiorgio ghisi\b|\bghisi\b.*\b(engrav|etching|print)\b/i.test(t)) return true;
  if (/\bbenozzo gozzoli\b|benozzo di lese/i.test(t)) return true;
  if (/\bgarofalo\b|benvenuto tisi da garofalo\b/i.test(t)) return true;
  if (/\bjean[- ]jacques[- ]de[- ]boissieu\b|\bboissieu\b.*\b(etch|engrav)\b/i.test(t)) return true;
  if (/\bchamber organ\b/i.test(t) && /\b(thomas chapman|aerophone)\b/i.test(t)) return true;
  if (/\bdurga\b|four[- ]armed.*lion|lion vehicle/i.test(t)) return true;
  if (/\bcardinal fernando\b|\bniño de guevara\b/i.test(t)) return true;
  if (/\bsaint nicholas of tolentino\b/i.test(t)) return true;
  if (/\bmidas\b.*\bpactolus\b|washing at the source of the pactolus/i.test(t)) return true;
  if (/\bprophet jeremiah\b.*\bsistine\b|\bsistine chapel\b/i.test(t)) return true;
  if (/\blamentation\b/i.test(t) && /\bpetrus christus\b|\bchristus\b.*\boil on wood\b/i.test(t)) return true;
  if (/\bwasherwomen\b/i.test(t)) return true;
  if (/\bdionysian figures\b/i.test(t)) return true;
  if (/\btotila\b.*\bbenedict\b/i.test(t)) return true;

  if (/\b(etching|engraving)\b.*\b(state of four|second state|third state of four)\b/i.test(t) && !/\b(b\.?\s*c\.|bce|dynasty|hieroglyph|pharaoh|egyptian tomb|egyptian museum)\b/i.test(t)) return true;

  if (/\broom \d+ of the louvre\b/i.test(t)) return true;
  if (/\bschematische darstellung\b/i.test(t) && /\b(scheintür|türrolle)\b/i.test(t)) return true;

  // Biblical Palestine / lecture slides that only mention “Egypt” in passing (not pharaonic art).
  if (/\bhebron\b/i.test(t) && /(lecture booklet|historic lecture|tanis in egypt|david'?s first capital|absolom|absalom|biblical)/i.test(t)) return true;
  // WWI enlistment / troop ephemera (Australia, etc.) — not Egyptian archaeology.
  if (/\b(service number|place of enlistment)\b/i.test(t) && /\b(brisbane|queensland|volunteer)\b/i.test(t) && !/\b(cairo|karnak|luxor|thebes|giza|nile|pharaoh|egyptian museum)\b/i.test(t)) return true;
  if (/\b(mascot|regiment'?s mascot)\b/i.test(t) && /\b(british volunteer|world war|western front)\b/i.test(t) && !/\b(egypt|cairo|nile|karnak|thebes|pharaoh)\b/i.test(t)) return true;
  // Modern cosmetic / fashion objects tagged “Egyptian” cosmetically.
  if (/\bcosmetic case\b/i.test(t) && !/(kohl|khol|faience|pharaoh|tomb|ancient egypt|egyptian cosmetic|new kingdom|ptolemaic)/i.test(t)) return true;

  // Museum catalog lines: sparse titles often lack deity names but are still on-theme.
  if (/\begyptian (antiquities|sculpture|statuette|statue|relief|stela|stele|minor arts|jewellery|jewelry|faience|bronze|wood|stone|vessel|amulet|beadwork)\b/i.test(t)) return false;
  if (/\b(department of egyptian|egyptian art gallery|gallery of egyptian|egyptian collection|museum of egyptian)\b/i.test(t)) return false;
  if (/\b(cairo|luxor|karnak|giza|saqqara|abydos|dendera|edfu|esna|thebes|memphis|elephantine)\b/i.test(t)
    && /\b(museum|excavat|antiquit|dynasty|bce|b\.?c\.e?|kingdom|period|tomb|temple)\b/i.test(t)) return false;

  // Strong Egyptology / pharaonic or MUST_MATCH anchor — keep; else drop (no dead “keep” branch).
  if (_egyptPositiveRe.test(t)) return false;
  return true;
}

/**
 * Greek & Hellenistic: MUST_MATCH includes "greek", "classical", myth names, "pan" (symposium chain),
 * etc. — yields East Asian "Pan Lang", travel lecture slides, WWI Commons, Orthodox Romanian bulk,
 * Piranesi capricci, and thin Europeana type lines.
 * @returns {boolean} true → drop row
 */
function ancientGreekNoiseReject(text) {
  var t = String(text || '').toLowerCase();
  if (_greekPositiveRe.test(t)) return false;

  if (/(sf[aâ]nt|sfântul|sfantul|cuvioas[aă]|maica domnului|iisus hristos|prohodul|pl[aâ]ngerea|îngroparea|ingroparea|adormirea|botezul lui|proroc ilie|haralambie|paraschiva|t[aă]ma[sș]|vasile grigore|unification national museum alba|pictor din familia)/i.test(t)) return true;

  if (/\b(shi rui|unkoku|tōgan|togan|sō shoku|so shoku|han rō|han ro|six-panel folding|mid autumn|moon festival|waiting for the moon)\b/i.test(t)) return true;
  if (/\b(chinese|japanese)\b.*\b(handscroll|folding screen|ink,.*paper|ink and color on silk)\b/i.test(t)) return true;

  if (/(historic lecture booklet|image description from historic lecture)/i.test(t)) return true;
  if (/\b(carrier pigeon|pigeons?\s+bathing|regiment'?s mascot|camp mascot)\b/i.test(t) && /\b(1914|1918|world war|western front|volunteer|france)\b/i.test(t)) return true;

  if (/\bgreek clubhouse\b/i.test(t) && /\b(queensland|tully|brisbane)\b/i.test(t)) return true;

  if (/\broman knife\b/i.test(t)) return true;

  if (/\btruppslagsm[aä]rke\b/i.test(t)) return true;

  if (/\bchardin\b/i.test(t) && /(stilleven|still life|cheese|eieren|eggs|ketel)/i.test(t)) return true;
  if (/\bvan dyck in spain\b/i.test(t)) return true;

  if (/\bpiranesi\b/i.test(t) && !/\b(marble relief|tetradrachm|gem|intaglio|coin)\b/i.test(t)) return true;

  if (/data\.europeana\.eu\/agent/i.test(String(text)) && /^\s*victory\s*$/i.test(String(text || '').replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim())) return true;

  return false;
}

/**
 * Gnosticism & mystery cults: MUST_MATCH substrings (agnostic→gnostic, diagnosis→gnosis,
 * dimorphic→orphic) plus search terms like "lion" (Yaldabaoth lion-faced) flood the grid with
 * zoos, zodiac Leo, Pope Leo, circus cats, and decorative metalwork.
 * @returns {boolean} true → drop row
 */
function gnosticMysteryNoiseReject(text) {
  var t = String(text || '').toLowerCase();
  if (_gnosticPositiveRe.test(t)) return false;

  if (/\b(mri|ct scan|cat scan)\b/i.test(t)) return true;
  if (/\bdiagnosis\b/i.test(t) && !/\bgnostic\b/i.test(t)) return true;

  if (/\b(zoo|circus|wirth'?s|moore park|bundaberg|trained lion|lion tamer|glass plate negative|powerhouse museum|ajuntament.*girona.*zoo|barcelona zoo)\b/i.test(t)) return true;
  if (/\b(liebig|chromo|pmr maeyaert|maeyaert)\b/i.test(t)) return true;
  if (/\b(steiff|soft toy)\b/i.test(t)) return true;
  if (/\b(felis leo|lion cub|lion mating|louisville zoo|leo constellation map)\b/i.test(t)) return true;
  if (/\b(nemean|hercules)\b/i.test(t) && /\blion\b/i.test(t)) return true;
  if (/\b(liberal arts|rhetorica\b|jan sadeler|maerten de vos)\b/i.test(t)) return true;
  if (/\bsigns of the zodiac\b/i.test(t) && /\bleo\b/i.test(t)) return true;
  if (/\b(pope leo|stemma.*leo|leo x\b)\b/i.test(t)) return true;
  if (/\bcrucifixion\b/i.test(t) && /\b(missal|papal)\b/i.test(t)) return true;
  if (/\bleo\b/i.test(t) && /\b(de morgan|peruzzi|baldessare|steiff|stemma|constellation|zodiac|signs of the zodiac|soft toy|carpet|water bowl)\b/i.test(t)) return true;

  if (/\blion\b/i.test(t)) {
    if (/(yaldabaoth|ialdabaoth|lion[-\s]faced|mithra|abraxas|demiurge|gnostic|archon|eleusin|orphic mystery|dionysian|bacchic)/i.test(t)) return false;
    var mithraicCtx = /mithra|mithraeum|tauroctony/i.test(t);
    if (/\bpair\b/i.test(t) && mithraicCtx) return false;
    if (/\b(zoo|circus|steiff|felis|aquamanile|nemean|hercules|constellation|cub|mating|pair|hunt|laneon|attacking a horse)\b/i.test(t)) return true;
  }

  // --- MONAD: biology / geography / mathematics false positives ---
  // "monad" as a 19th-c biology term (microorganism) and as a geographic name collide with
  // the Gnostic/Neoplatonic "divine monad". Reject non-philosophical contexts.
  if (/\bmonad/i.test(t) && !/(gnostic|neoplatonic|leibniz|pythagor|pleroma|hermetic|emanat|divine monad)/i.test(t)) {
    if (/\b(flagell|volvox|artemia|bacteria|torula|protamoeba|gonium|blainville|zoophytolog|protozoolog|bacteriolog|infusion of|rapid multiplication|pair of flagella|dead monad|life history.*monad|monad.*life history)\b/i.test(t)) return true;
    if (/\bmonadnock\b|\bmont.*monad\b|\bmt\.?\s*monad/i.test(t)) return true;
    if (/\b(dudeney|amusements in mathematics|henry ernest dudeney|recreational math)\b/i.test(t)) return true;
  }

  // --- "THOMAS" as creator first name flooding V&A Science ---
  // Search terms for Gospel/Acts/Book of Thomas cause V&A to return every work whose
  // creator happens to be named Thomas (Rowlandson, Bewick, Chippendale, Sheraton, Hope…).
  if (/\bthomas\b/i.test(t) && !_gnosticPositiveRe.test(t)) {
    if (/\bdr\.?\s*syntax\b|\bsearch.*picturesque\b|\browlandson\b/i.test(t)) return true;
    if (/\bbewick\b/i.test(t) && /\b(quadrupeds?|british birds?|eagle owl|la bagatelle|natural history|history of birds)\b/i.test(t)) return true;
    if (/\bchippendale\b/i.test(t) && /\b(director|cabinet.maker|candle stand|torchère|torchere|woodwork|gentleman.*cabinet)\b/i.test(t)) return true;
    if (/\bsheraton\b/i.test(t) && /\b(cabinet|upholster|drawing.book)\b/i.test(t)) return true;
    if (/\bhope\b/i.test(t) && /\b(pier table|console table)\b/i.test(t)) return true;
    if (/\b(thomas stothard|thomas uwins|thomas allom|thomas watson.*gentleman|thomas dekker|thomas kyd|thomas murner|thomas hodson)\b/i.test(t)) return true;
    if (/\bstevengraph\b/i.test(t)) return true;
  }

  // --- WW1 / Prisoners of War false positives ---
  // "cosmic prison", "world prison", "divine spark prison" match POW medals and Old Prison
  // building watercolours which have no Gnostic content.
  if (/\b(world war|ww\s*i\b)\b/i.test(t) && /\bmedal\b/i.test(t) && !_gnosticPositiveRe.test(t)) return true;
  if (/\b(enthoven|prisoners of war fund|british prisoners of war)\b/i.test(t)) return true;
  if (/\bbossanyi\b/i.test(t) && /\bprisoner\b/i.test(t)) return true;
  if (/\bold prison\b/i.test(t) && /\b(york|northleach|watercolour|building)\b/i.test(t)) return true;

  // --- Generic garment / fashion false positives ---
  // Manichaean "robe of light" / "electi garment" terms collide with V&A textile records.
  if (/\bgarment\b/i.test(t) && !/(manichaean|electi|robe of light|light.*robe|sophia|eleusin|gnostic)/i.test(t)) {
    if (/\b(woven cotton|wrapped garment|garment part|fashion plate)\b|\buttaradhyayan/i.test(t)) return true;
  }

  return false;
}

/**
 * Persian & Zoroastrian: MUST_MATCH "persian" hits Persian cats, cave room names, fashion furs,
 * Syria travel lectures, and WWI Europe — not Iranian or Parsi culture.
 * @returns {boolean} true → drop row
 */
function persianZoroastrianNoiseReject(text) {
  var t = (text || '').toLowerCase();

  if (/\bpersian cats?\b|\bcat show\b.*\bpersian\b|\bpersian\b.*\bcat show\b|\bwardman park\b|\bedna b\.?\s*doughty\b|\blouise grogan\b/i.test(t)) return true;
  if (/\bpersian chamber\b/i.test(t) && /(jenolan|orient cave|new south wales|blue mountains.*cave|frank hurley)/i.test(t)) return true;
  if (/\bcyclamen\b/i.test(t)) return true;
  if (/\btailteann games\b|\beoin o'?duffy\b|\broyal irish academy\b|\b19 dawson street\b|\bkevin o'?higgins\b|\bw\.?\s*b\.?\s*yeats\b/i.test(t)) return true;
  if (/\bpontoon bridge\b/i.test(t) && /\bfrance\b/i.test(t) && /(world war|western front|\b1914|\b1918)/i.test(t)) return true;
  if (/\bcribb and foote\b/i.test(t) || /\bqueensland\b.*\belaborately decorated page of a photo album\b/i.test(t)) return true;
  if (/\bdistant view of damascus\b|\bdamascus lies on the western margin\b/i.test(t) && !hasPersianCultureSignal(t)) return true;
  if (/\beuphrates ferry\b|\btellel[\s-]*abmar\b|\bmesopotamia when babylon\b/i.test(t) && !hasPersianCultureSignal(t)) return true;
  if (/\b(astrakan|astrakhan|namaak)\b/i.test(t) && /\b(hoed|hoeden|mantel|kraag|mof in|gevoerd|onbekend|modemuseum|hasselt)\b/i.test(t) && !hasPersianCultureSignal(t)) return true;
  if (/\bbain news service\b/i.test(t) && !hasPersianCultureSignal(t)) return true;
  if (/\bnew-york tribune\b.*\billustrated supplement\b/i.test(t) && !hasPersianCultureSignal(t)) return true;

  // Buddhist / East Asian content without Persian culture signal
  if (/\b(bodhisattva|buddh(?:ist|ism)|jiz[oō]|monju|mañjuśrī|manjushri|mañjuśrī|kṣitigarbha|ksitigarbha|amitabha|amida\b|shakyamuni|avalokitesvara|kannon|guanyin|jataka|prajna|sutra|mantra)\b/i.test(t) && !hasPersianCultureSignal(t)) return true;
  if (/\b(japanese|japan)\b.{0,60}\b(manuscript|scroll|folio|sutra|buddhist|woodblock|nishiki|rinpa|yamato)\b/i.test(t) && !hasPersianCultureSignal(t)) return true;

  return false;
}

/**
 * Slavic Pre-Christian: MUST_MATCH includes "russia", "vasnetsov", etc. — matches 1917 costume plates,
 * Symbolist painting, artist portraits, and Orthodox hagiography.
 * @returns {boolean} true → drop row
 */
function slavicPreChristianNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // 1917 militia-uniform / Bakst journal plates — often Russian metadata only; \b breaks on Cyrillic inflections
  // (журнала, бакста), and Latin "forma"/"milic" never match "форма"/"милиции".
  if (/(1917|1918)/.test(t) && /(bakst|бакст|milic|militia|милиц|форм|форма|художник|проект|costume|uniform|theatrical|журнал|рисунок|одесск|первой мировой|российск.{0,20}республик|театральн|world war i|first world war|апрел)/i.test(t)) return true;
  // Militia-uniform + Great War year even when artist line omits Bakst (Commons often sparse English)
  if (/(милиц|militia).{0,80}(1917|1918)|(1917|1918).{0,80}(милиц|militia)/i.test(t)) return true;
  if (/\bb[oö]cklin\b/i.test(t) && /\b(villa am meere|villa by the sea|am meer)\b/i.test(t)) return true;
  if (/\bnesterov\b.*\bvasnetsov\b|\bportrait of\b.*\bvasnetsov\b|\bptvvasnecova\b/i.test(t)) return true;
  if (/\bcatalogo della mostra\b|\bpage \d+\s*crop\b|\binternet archive\b.*\bcatalogodella/i.test(t)) return true;
  if (/\b(saint prince|st\. prince)\b/i.test(t) && /(chernigov|chernigovsky|chernikov|michael of chernigov)/i.test(t)) return true;
  if (/\bvladimir cathedral\b.*\bkiev|\bkiev.*\bvladimir cathedral\b/i.test(t) && !hasSlavicMythFolkSignal(t)) return true;
  if (/\barchangel church\b|\bst\. michael the archangel church\b/i.test(t) && !hasSlavicMythFolkSignal(t)) return true;

  // California / North American nature content — not Slavic
  if (/\b(sequoia|big\s+tree|calaveras\s+(grove|mammoth)|mariposa\s+grove|redwood\s+grove|mammoth\s+tree|yosemite|california\s+(forest|tree|grove|sequoia))\b/i.test(t) && !hasSlavicMythFolkSignal(t)) return true;
  // Vischer / California botanical / survey publications
  if (/\bvischer\b/i.test(t) && /\b(california|sequoia|mammoth|big\s+tree|forest)\b/i.test(t)) return true;

  return false;
}

/**
 * Norse & Germanic mythology: MUST_MATCH uses short tokens (odin, thor, tyr, valhalla) that match
 * unrelated strings (Odilon Redon, Thorburn, martyr, Scandinavian hotels named Valhalla).
 * @returns {boolean} true → drop row
 */
function norseMythologyNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // MUST_MATCH uses substring "thor" — matches almost every "author" / "authors" in museum metadata (not Norse Thor).
  var tNoAuthor = t.replace(/\b(co[-– ]?)?authors?\b/gi, ' ');
  if (/thor/i.test(t) && !/thor/i.test(tNoAuthor) && !hasNorseMythContext(t)) return true;

  // Further Thor disambiguation: named vessels, missiles, species, places, cosplay
  if (/\bthor\b/i.test(t) && !hasNorseMythContext(t)) {
    if (/\b(uss|hms|arc[-\s]4|cable\s+(repair\s+)?ship|repair\s+ship|san\s+francisco\s+naval)\b/i.test(t)) return true;
    if (/\b(missile|rocket|irbm|icbm|launch\s+vehicle|jupiter\s+titan)\b/i.test(t)) return true;
    if (/\bthor\s+amboinensis\b/i.test(t)) return true;
    if (/\ble\s+thor\b/i.test(t)) return true;
    if (/\bcosplay\b/i.test(t)) return true;
    if (/\btafeldruiven\b/i.test(t)) return true;
  }

  // Substring MUST_MATCH hits: odin in Odilon, thor in Thorburn, tyr in martyr
  if (/\bodilon\b/i.test(t) && !hasNorseMythContext(t)) return true;
  if (/\bthorburn\b/i.test(t)) return true;
  if (/\b(martyr|martyrdom)\b/i.test(t) && !hasNorseMythContext(t)) return true;

  // Classical Greek myth — Met Italian panels, Redon Apollo, etc.
  if (/\b(argonaut|jason and|golden fleece|story of the argonaut|scenes from the story)/i.test(t) && !hasNorseMythContext(t)) return true;
  if (/\bapollo\b/i.test(t) && /\b(redon|chariot of apollo|tempera on wood|jacopo|biagio|sellai)/i.test(t) && !hasNorseMythContext(t)) return true;
  if (/\bhan gan\b|night-shining white/i.test(t)) return true;

  // Newspapers, yachting, Kaiser trophy — not Norse myth
  if (/\b(yacht|ocean race|new-york tribune|library of congress)\b/i.test(t) && /\b(kaiser|cup presented)\b/i.test(t)) return true;

  // Zines / punk press (RE/SEARCH, "Valhalla" as editor name)
  if (/rough trade.*san francisco|re\/search.*no\.|editor:.*valhalla vale/i.test(t)) return true;

  // Europeana biology / taxonomy noise (weak "ragnar"/plant matches)
  if (/\b(aristolochia|dicliptera|eugenia)\s+[a-z][a-z-]+\b/i.test(t) && /\b(merxm|aubl\.|kunth)/i.test(t)) return true;

  // "Kensington Valhalla" — V&A gallery name applied to portraits of Renaissance masters
  if (/\bkensington\s+valhalla\b/i.test(t)) return true;

  // "Valhalla" as street, hotel, theatre, photo inventory — not the mythic hall
  if (/\bvalhall/i.test(t)) {
    if (hasNorseMythContext(t)) return false;
    if (/\b(hotel|hotell|hostel|teater|theatre|theater|teatro|samlingslokal|stationsgatan|furnesvegen|sandviken|hamar|västerås|vasteras|stryneelva|stryne|tonning|municipality|kommun|jul\.?fest|vy från|vy fran|utsikt|passfoto|porträtt|portratt|havsvik|maryhill|agneberg|stora hotellet|strandstugan|foto\s*1926|photograph.*glass|glass plate|affisch|unknown|okänd|okand|fotografi|påsiktsbild|pasiktsbild|bilder,\s*fotografi|river view|elva\b|fjord|bakken\b|solvang)\b/i.test(t)) return true;
  }

  // Europeana near-empty records that only hit "valhalla" geographically
  if (/\bvalhall/i.test(t) && t.length < 220 && /\b(okänd|okand|unknown)\b/i.test(t) && /(fotografi|photograph|påsiktsbild|pasiktsbild|bilder|affisch|\bcd\b)/i.test(t) && !hasNorseMythContext(t)) return true;

  return false;
}

/**
 * Roman Classical: bare "roman" matches "Roman Catholic", "Roman nose", etc.; "household" from
 * lares/lar search terms surfaces modern household-goods photos.
 * @returns {boolean} true → drop row
 */
function ancientRomanNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // "Roman Catholic" / ecclesiastical contexts — not ancient Rome
  if (/\broman\s+catholic\b|\broman\s+church\b|\bcatholic\s+church\b.*\broman\b/i.test(t) && !hasRomanCultureSignal(t)) return true;

  // "Household" from lares/lar search terms matching modern products, gas conservation, latrines, etc.
  if (/\bhousehold\b/i.test(t) && !hasRomanCultureSignal(t)) return true;

  // Modern sub-Saharan / South/East Asian geography with no Roman archaeology signal
  if (/\b(mombasa|nairobi|kampala|lagos|accra|dar\s+es\s+salaam|kigali|kinshasa)\b/i.test(t) && !hasRomanCultureSignal(t)) return true;

  return false;
}

/** Themes that share weak MUST_MATCH / rescue paths (mood bundles, Occult Revival picks). */
var OCCULT_REVIVAL_CLUSTER = {
  theosophy: 1,
  rosicrucian: 1,
  freemasonry: 1,
  ceremonial: 1,
  hermetic: 1,
  divination: 1,
};

/**
 * Occult-revival cluster: drop museum-catalog noise that still hits MUST_MATCH or term rescue
 * (e.g. bare "esoteric", "medium:", Shakespeare prints, fringe mysticism, Open Library stubs).
 * @returns {boolean} true → drop row
 */
function occultRevivalClusterNoiseReject(text, themeKey, titleOpt) {
  if (!themeKey || !OCCULT_REVIVAL_CLUSTER[themeKey]) return false;
  var t = String(text || '').toLowerCase();
  if (!t.trim()) return true;

  var titleT = String(titleOpt || '').toLowerCase().trim();

  var strongOccult = /(theosoph|blavatsky|steiner|anthroposoph|leadbeater|besant|goetheanum|mahatma letters|thought forms|akashic|root races|spiritualism|séance|seance|clairvoy|ectoplasm|swedenborg|golden dawn|crowley|thelema|rider waite|waite tarot|eliphas|lévi|levi occult|rosicruc|rose croix|fama fraternitatis|chymical wedding|fludd|michael maier|hermes trismeg|corpus hermetic|emerald tablet|tabula smaragdina|grimoire|enochian|john dee|sigil|talisman|pentacle|goetia|solomonic|freemason|masonic|tracing board|compass square|hiram abiff|tarot|chiromancy|palmistry|scrying|crystal ball|geomancy|ouroboros|manichae|kephalaia|psychical research)/i.test(t);

  if (/\bmedium\s*:\s*(oil|watercolor|watercolour|canvas|panel|paper|charcoal|ink|etching|lithograph|photograph|bronze|wood|marble|silk|textile|ceramic|glass|metal|gouache|tempera|acrylic|pen|pencil|platinum|albumen|gelatin)/i.test(t) && !strongOccult) return true;

  // Shakespeare / theatre canon in the *title* — reject even if description lists unrelated keywords (catalog noise).
  if (titleT && titleT.length < 120) {
    if (/\b(hamlet|othello|macbeth|king lear|romeo and juliet|merchant of venice|midsummer night|taming of the shrew|much ado about nothing|julius caesar|antony and cleopatra|henry iv\b|henry v\b|henry vi|henry viii|titus andronicus|two gentlemen of verona|loves labou|measure for measure)\b/i.test(titleT) &&
        !/(tarot|grimoire|occult|vision|ghost|witches|prophecy|enochian|illuminated|mystical|esoteric christian|hermetic)/i.test(titleT)) return true;
  }

  if (/mayas and the quiches|sacred mysteries among the mayas|11,?500 years ago.*maya/i.test(t)) return true;

  if (/bencao gangmu|\bbencao\b.*gangmu|chinese materia medica/i.test(t)) return true;

  if (/old man with a gold chain/i.test(t) && !strongOccult) return true;

  if (/\bsvetteduk\b|\bveronikas svetteduk\b/i.test(t)) return true;

  if (/historical book cover|open library.*cover|covers\.openlibrary\.org/i.test(t) && !strongOccult) return true;

  if (/\buntitled\b/i.test(t) && t.length < 160 && !strongOccult) return true;
  if (/^panel$/i.test(t.replace(/\s+/g, ' ').trim()) && t.length < 80) return true;

  return false;
}

/**
 * Fairy & Faerie Art: Met hits often matched via generic search-term words (e.g. historical,
 * collection) or anchor crumbs, or are Brewster & Co. carriage design sheets — not fairy subject matter.
 * @returns {boolean} true → drop row
 */
function faerieArtNoiseReject(text) {
  var t = String(text).toLowerCase();
  if (/\bfairy\b|\bfaerie\b|\bfairies\b|faerie queene|fairy queen|titania|oberon|\bpuck\b|faun|nymph|sylph|pixie|sprite|brownie|changeling|\belf\b|elves\b|enchanted|rackham|spenser|cottingley|midsummer night|fairy tale|fairyland|flower fairy|arthur rackham|richard dadd|edmund dulac|doyle fairy|fitzgerald|seelie|unseelie|will o'|wisp|goblin|leprechaun|\bfae\b|\bfey\b|fauns|satyrs|enchantment\b|spenser's fairy|spenser.*faerie/i.test(t))
    return false;
  if (/\bbrewster\b|brewster\s*&\s*co|carriage design|design for (a )?(landau|coach|phaeton|omnibus|wagon|sleigh|brougham|victoria|spider|whitechapel)\b|(\bphaeton|\bcoach|\blandau|\bgig|\bsleigh|\bomnibus|\bvictoria|\bbrougham\b|whitechapel)\s*#\s*\d{2,4}[a-z]?\b/i.test(t))
    return true;
  return false;
}

/**
 * Calima culture precision filter (was inline in bucket-pool). Reject non-Calima cultures, botany, etc.
 * @param {string} calimaTxt title + description + medium, lowercased
 * @returns {boolean} true → drop row
 */
function calimaNoiseReject(calimaTxt) {
  var t = String(calimaTxt || '').toLowerCase();
  var calimaCore = /\bcalima\b|\bmalagana\b|\byotoco\b|\bilama\b|\bsonso\b|calima\s+yotoco|calima\s+ilama|calima\s+gold|calima\s+ceramic|calima\s+pectoral|calima\s+mask|cleveland.*calima|metropolitan.*calima|\bmet\b.*calima/i;
  if (!calimaCore.test(t)) return true;
  var calimaCultureOk = /\bcalima\b|\bmalagana\b|\byotoco\b|\bilama\b|\bsonso\b|hacienda\s+malagana/i;
  var calimaOtherCulture = /\b(quimbaya|muisca|chibcha|tairona|tolima|tierradentro|nari[ñn]o|zen[úu]|zenu|sin[úu]|sinu|san\s+agust[ií]n)\b/i;
  if (calimaOtherCulture.test(t) && !calimaCultureOk.test(t)) return true;
  var calimaBotany = /\b(anthurium|philodendron|inga\s+[a-z]|solanum|dioscorea|guarea|euphorbia|polygonoides|hartwegii|pezizifera|heterocraspedon|holquinianum|debilis|guidonia|kew gardens|royal botanic|herbarium|type specimen|flora of|botanisk|botanische|\bcroat\b|\bbenth\.|ex willd|humb\.\s*&\s*bonpl)/i;
  if (calimaBotany.test(t)) return true;
  if (/\b(örhänge|örhangen|skiva)\b/i.test(t) && !/\bcalima\b/i.test(t)) return true;
  return false;
}

/**
 * Jewish & Hebrew Manuscripts: bare "jewish" / "hebrew" search terms pull in ethnographic
 * portraits, porcelain figurines, advertising posters, synagogue architecture photos,
 * and wedding ceremony photographs that have no manuscript or document content.
 * @returns {boolean} true → drop row
 */
function jewishManuscriptsNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // Strong on-theme signals — always keep
  if (/(manuscript|illuminated|torah\b|haggadah|ketubah|parchment|vellum|hebrew\s+(text|script|calligraphy|inscription|lettering|writing)|prayer\s+book|shiviti|mizrah|amulet|mezuzah|talmud|kabbalistic|folio\b|codex\b|sofer\b|sefer\b|siddur|machzor|megillah|midrash|genizah|hebrew\s+manuscript|jewish\s+manuscript|illuminated.{0,20}hebrew|synagogue\s+(art|interior\s+decoration|ark|bimah|ornament)|scroll.{0,30}(torah|hebrew|jewish)|ketubah|esther\s+scroll|purim|jewish\s+art\s+object|jewish\s+religious\s+object|ritual\s+object\s*(judaism|jewish)|judaica\b|esnoga|jewish\s+(ceremony|ritual).{0,40}(object|artefact|artifact|illustration))/i.test(t)) return false;

  // Porcelain / ceramic figurines of "Jewish pedlar"
  if (/\bjewish\s+ped(?:lar|dler|ler)\b/i.test(t)) return true;

  // Ethnographic portraits: "Jewish [person type]" + visual medium without manuscript signal
  if (/\bjewish\b/i.test(t) && /\b(girl|woman|man|nurse|boy|family|bride|peasant|costume|people)\b/i.test(t) &&
      /\b(photograph|watercolour|watercolor|porcelain|figure\b|figurine|painting|poster)\b/i.test(t)) return true;

  // Advertising / commercial print (Levy's bread campaign, etc.)
  if (/you\s+don.{0,5}t\s+have\s+to\s+be\s+jewish/i.test(t)) return true;
  if (/levy.{0,10}(bread|rye\s+bread)/i.test(t)) return true;

  // Wedding ceremony photographs / ethnographic albums without document signal
  if (/\bjewish\s+wedding\b/i.test(t) && /\b(photograph|photo|ceremony|album|ritual\s+photograph)\b/i.test(t)) return true;
  if (/\bwedding\s+rituals?\b/i.test(t) && /\b(photograph|album|turkestan)\b/i.test(t)) return true;
  if (/\bturkestan\s+album\b/i.test(t)) return true;

  // Synagogue exterior / interior architecture photographs without art/object signal
  if (/\b(voorgevel|synagoge\s+voorgevel|facade\s+synagogue|exterior.*synagogue|synagogue.*exterior)\b/i.test(t)) return true;
  if (/\bsynagoge?\b/i.test(t) && /\b(interieur|interior)\b/i.test(t) && !/\b(ark|bimah|menorah|scroll|torah|ornament|decoration|art|painting|illumination)\b/i.test(t)) return true;

  // Jewish Restaurant / commercial genre scene
  if (/\bjewish\s+restaurant\b/i.test(t)) return true;

  // Pure geographic panoramas of the Holy Land without manuscript signal
  if (/\b(panorama\s+des\s+heiligen\s+landes|geographisch.?topographische\s+darstellung\s+pal[aä]stinas)\b/i.test(t)) return true;

  return false;
}

/**
 * Western Medieval & Gothic: Renaissance sculptors (Giambologna, Tacca) and modern academic
 * publications get matched on broad terms like "medieval", "gothic", "Samson".
 * @returns {boolean} true → drop row
 */
function medievalGothicNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // Mannerist / Renaissance bronze sculptors — not medieval or gothic art
  if (/\b(giambologna|giovanni\s+(di\s+)?bologna|jean\s+de\s+boulogne|giovanni\s+da\s+bologna)\b/i.test(t)) return true;
  if (/\bpietro\s+tacca\b/i.test(t)) return true;

  // 20th-century academic / cartographic publications about medieval history (not medieval artifacts)
  if (/\b(19[3-9]\d|20[0-2]\d)\b/.test(t) &&
      /\b(atlas|map\s+of|survey|historical\s+introduction|gazetteer|publication|encyclopedia|encyclopaedia|crusades\s+map|map\s+.*crusades)\b/i.test(t) &&
      !/\b(manuscript|illuminated|folio|parchment|vellum|codex|medieval\s+art|medieval\s+painting|altarpiece|reliquary|icon\b|ivory\b|embroidery|tapestry)\b/i.test(t)) return true;

  return false;
}

/**
 * Byzantine & Orthodox Sacred: Mughal/Indian manuscript illustrations surface on broad terms
 * like "gospel", "sacred", "tempera on paper". Reject clearly non-Byzantine content.
 * @returns {boolean} true → drop row
 */
function byzantineOrthodoxNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // Strong Byzantine/Orthodox signals — always keep
  if (/(byzantine|orthodox|coptic|icon\b|iconograph|hagiograph|theotokos|pantocrator|deesis|mandylion|gospel\s+book|psalter\b|liturgical\b|egg\s+tempera\b|gold\s+ground\b|tempera\s+on\s+wood\b|diptych\b|triptych\b|holy\s+image|eastern\s+church|greek\s+orthodox|ethiopian\s+(christian|church|gospel|manuscript|prayer)|illuminated\s+(gospel|psalter|lectionary)|gilded\s+manuscript|slavonic\s+manuscript|byzantine\s+art|byzantine\s+manuscript)/i.test(t)) return false;

  // Mughal / North Indian illustrated manuscripts — clearly not Byzantine
  if (/\b(razm.?nama|mahabharata\b|mughal\b|bilal\s+habshi|naqib\s+khan|mir\s+ghiyath|akbar|jahangir|humayun|shah\s+jahan|babur\b|razm.nama|book\s+of\s+wars.*persian|persian.*book\s+of\s+wars|adi.parva|razmnama)\b/i.test(t)) return true;

  // Hindu ritual/sacrificial scenes without any Byzantine signal
  if (/\b(brahmin|adi.parva|sacrifice\s+for\s+the\s+emergence|dhrishtadyumna|upayaja|yaja\s+and\s+upayaja)\b/i.test(t)) return true;

  return false;
}

/**
 * Noise guard for Master Prints & Engravings (theme: engraving).
 * Rejects Flickr photographs that are clearly aviation/military archive shots
 * or other photographic records with no printmaking content.
 */
function engravingNoiseReject(text) {
  var t = (text || '').toLowerCase();
  // Aviation / military photography: WWI aircraft albums, serial numbers on tail fins, etc.
  if (/\baircraft\b/.test(t) && /\b(fuselage|tail\s*fin|hangar|roundel|aeroplane|biplane|triplane)\b/.test(t)) return true;
  // Archive catalog style: "digital copies of photographs in an album" with no printmaking signals
  if (/digital\s+copies?\s+of\s+photographs/.test(t) && !/\b(engrav|etch|woodcut|lithograph|intaglio|mezzotint|aquatint|burin|copperplate)\b/.test(t)) return true;
  // Photographs of aircraft crashes, hangars, ground crew — no print art relevance
  if (/\bground\s+crew\b/.test(t) && /\b(aircraft|airplane|aeroplane|flying corps|royal flying)\b/.test(t)) return true;
  return false;
}

module.exports = {
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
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
};
