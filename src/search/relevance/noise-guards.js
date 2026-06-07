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
  return /(baba yaga|kosche|koshche|firebird|zhar ptitsa|\bleshy\b|\blesnik\b|rusalka|domovoi|perun|veles|mokosh|mokosz|bylina|bogatyr|ilya murom|alyosha popovich|morana|marzanna|kupala|kupała|dziady|slavic myth|slavic folklore|russian folklore|lubok|bilibin|vasnetsov.*(koshche|ivan|bogatyr|knight|firebird|alyosha|volga|three)|mikulas ales|mikol[aá][sš] ale[šs]|ale[šs].*zalov|zalov.*morana|je[cz] sl|legend.*slav|chernobog|rodnovery|volkhv|svantevit|svetovit|arkona|radzivil|radziwi)/i.test(s);
}

/** Slavic archaeology / early medieval material culture (rescue for museum find titles). */
function hasSlavicArchaeologyOrMaterialSignal(s) {
  return /\bslavic\b/i.test(s) && /(archaeolog|excavat|necropol|cemetery|pottery|vessel|ware|bead|grodzisko|prague type|san river|kladno|rzesz|benešov|klučov|6th\s+century|7th\s+century|8th\s+century|9th\s+century|10th\s+century|11th\s+century|early slavic|early medieval pottery|city of prague museum|museum of kladno)/i.test(s);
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

  // Surname / placename collisions on bare "witch" (Flickr Commons).
  if (/\bwitcher\b/i.test(t)) return true;
  if (/\bwitch rocks\b/i.test(t) && !/\b(witch trial|sabbath|folk magic|hexen|sorcery)\b/i.test(t)) return true;
  if (/\b(astor)\b/i.test(t) && !/\b(witch trial|sabbath|sorcery|hexen|malefic|malleus)\b/i.test(t)) return true;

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
 * Divination & Tarot: reject military/fashion/library junk without cartomancy/palmistry signals.
 * @returns {boolean} true → drop row
 */
function divinationNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (/(tarot|palmistry|chiromancy|divination|cartomancy|scrying|crystal ball|fortune.?tell|lenormand|oracle|geomancy|sibyl|soothsayer|augury|omen|prophetic|visconti|minchiate|playing card|tarot card|astrologer|tea leaf reading)/i.test(t))
    return false;
  if (/\b(fleet review|destroyer|frigate|submarine|naval parade|warship|jubilee fleet|hr\.?ms\.|hms\s+[a-z]{3,}|onderzeeboot)\b/i.test(t)) return true;
  if (/^\s*hat\s*$/i.test(String(text || '').trim())) return true;
  if (/\bhat\b/i.test(t) && !/(tarot|palmistry|motion_tarot|divination|fortune|card|oracle)/i.test(t)) return true;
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

  // "hermetic" frequently collides with "hermetically sealed" lab / biology texts.
  // If the only signal is sealing/containers and there is no Hermeticism vocabulary, drop.
  if (/\bhermetic(?:ally)?\s+sealed\b/i.test(t) && !/(trismeg|hermes\b|corpus hermetic|hermetica\b|poimandres|pimander|emerald tablet|tabula smaragd|asclepius\b|prisca theologia|ficino|agrippa|occulta philosophia|john dee|monas hieroglyphica|kircher|kybalion|mercurius philosophorum|alchem|chym)/i.test(t)) {
    return true;
  }

  // Botanical "mercury" (Mercurialis) is not Hermeticism.
  if (/\b(mercurialis|dog'?s\s+mercury|mercurialis\s+perennis|chenopodium|goosefoot)\b/i.test(t) &&
      !/(mercurius philosophorum|philosophical mercury|quicksilver\b|alchem|chym|trismeg|hermes trismeg|tabula smaragd|emerald tablet)/i.test(t)) {
    return true;
  }

  // "Mercury" as the Roman messenger god / Aeneid scenes ≠ Hermes Trismegistus / Hermetic tradition.
  if (/\bmercury\b/i.test(t) && /\b(aeneas|aeneid|carthage|virgil)\b/i.test(t) && !/(trismeg|hermes trismeg|mercurius philosophorum|tabula smaragd|emerald tablet|corpus hermetic)/i.test(t)) {
    return true;
  }

  // Rhetoric allegory and other genre prints sometimes carry a caduceus, but aren't Hermetic.
  if (/\brhetoric\b/i.test(t) && /\bcaduceus\b/i.test(t) && !/(trismeg|hermes trismeg|corpus hermetic|hermetica\b|tabula smaragd|emerald tablet|poimandres|asclepius\b)/i.test(t)) {
    return true;
  }

  // Name-collision term: "Sylvester" returns vast unrelated portrait/photo sets.
  if (/\bsylvester\b/i.test(t) && !/(hermet|trismeg|corpus hermetic|emerald tablet|tabula smaragd|poimandres|asclepius\b|ficino|agrippa|john dee|kircher|alchem|chym)/i.test(t)) {
    return true;
  }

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

  // V&A "Barr, Flight & Barr" / "Flight & Barr" — Worcester porcelain manufacturer whose name
  // "Flight" matches alchemical bird-flight / eagle-ascending search terms.
  if (/\b(?:barr\s*[,&]\s*flight|flight\s*(?:&|and|\+)\s*barr|flight\s*,\s*barr)\b/i.test(t)) return true;

  // V&A Victorian photographic archive — not alchemical regardless of photographer surname.
  if (/national\s+photographic\s+record\s+and\s+survey/i.test(t)) return true;

  // "stone" noise: V&A returns many items where "stone" matches only an artist surname
  // (Stone, Benjamin Sir; Stone, H.M.; Alix Stone; Stone and Kemp; Stone, Nicholas the Elder)
  // or a physical/geological context (stone bridge, stone curlew, stepping stones, stone font).
  // Allow only when a genuine alchemical "stone" compound or broader alchemical vocabulary
  // accompanies it — e.g. "philosopher's stone", "lapis philosophorum", "athanor", "alembic".
  if (/\bstone\b/i.test(t)) {
    var alchVocab = /alchemi|ouroboros|athanor|alembic|retort\b|rebis|nigredo|rubedo|albedo|splendor\s+solis|rosarium|atalanta\s+fugiens|\bmaier\b|khunrath|\bfludd\b|\bripley\b|paracelsus|spagyri|chymic|hermeti|transmut|philosopher.{0,4}stone|stone.{0,4}philosopher|lapis\s+philosophorum|prima\s+materia|viridarium|lambspring|aurora\s+consurgens/i;
    if (!alchVocab.test(t)) return true;
  }

  return false;
}

/**
 * Surrealism (expanded): many library/aggregator APIs return “text” records
 * (agreements, pamphlets, exhibition leaflets, administrative documents) that
 * match broad movement terms but are not artwork objects.
 * @returns {boolean} true → drop row
 */
function surrealismNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (!t) return false;

  // Core era guard: Surrealism is primarily 1924–1945 (with strong spillover into the 1950s/60s).
  // Many backends return vast numbers of unrelated "still image" records from any era.
  // Keep out-of-era rows only if they have a strong Surrealist artist/movement signal.
  var coreSurArtist = /\b(dal[ií]|magritte|ernst|mir[oó]|tanguy|masson|matta|brauner|arp|duchamp|picabia|man ray|oppenheim|bellmer|tanning|carrington|varo|sage|toyen|fini|cahun|lee miller|wifredo|wilfredo|lam|dom[ií]nguez|cornell|seligmann|donati|ubac|brassa[iï])\b/i;
  var movementSignal = /\b(surrealism|surrealist|surrealisme|surréalisme|cadavre exquis|exquisite corpse|rayograph|solarization|automatism|automatic writing|écriture automatique|ecriture automatique|decalcomania|frottage|grattage|paranoiac|readymade|objet surrealiste|objet|surrealist object)\b/i;
  var y = t.match(/\b(1[6-9]\d{2}|20\d{2})\b/);
  if (y) {
    var year = parseInt(y[1], 10) || 0;
    if (year && (year < 1916 || year > 1972)) {
      if (!coreSurArtist.test(t) && !movementSignal.test(t)) return true;
    }
  }

  // Hard-drop recurring non-artwork clusters that keep leaking under broad movement queries.
  // These are not Surrealist artworks; they are generic documentary/advertising/health-ephemera sets.
  // (If a genuine Surrealist signal is present, keep.)
  if (!coreSurArtist.test(t) && !movementSignal.test(t)) {
    // Heidelberg / Bibliotheca Palatina: fortune-telling manuscript pages repeatedly leak into Surrealism.
    if (/\bwahrsagebuch\b|\bcpg\s*7\b|cpg7%3a|\bdigi\.ub\.uni-heidelberg\.de\b/i.test(t)) return true;

    // V&A: Andrew Pitcairn-Knowles “air bath / sun-bath / nature cure resort / cars” series.
    if (/\bpitcairn-?knowles\b/i.test(t) && /\b(air\s*-?\s*bath|sun\s*-?\s*bath|sunbath|bath\s*-?\s*cabinet|nature\s*cure|resort|physical\s*culture|cabinet-?bath|foot-?bath|shower-?bath|warp)\b/i.test(t)) return true;
    if (/\b(air\s*-?\s*bath|sun\s*-?\s*bath|sunbath|nature\s*cure\s*resort|air\s*bath\s*in\s*the\s*rain|sun-?bath-?cabinet|steam\s*cabinet-?bath)\b/i.test(t)) return true;
    if (/\b(delaunay-?belleville|peugeot)\b/i.test(t) && /\bcar\b|\bcar\s+no\.\s*\d+\b/i.test(t)) return true;

    // V&A: Rolf Brandt carpentry / sawmill series (not surrealism).
    if (/\brolf\b.*\bbrandt\b/i.test(t) && /\b(carpenter|sawmill|planing|toys?\b|bench)\b/i.test(t)) return true;
  }

  // Strong artwork/object signals — if present, keep (even if text-y words appear).
  var artSignal = /\b(painting|oil on|canvas|drawing|watercolou?r|gouache|pastel|collage|photograph|photography|print|etching|lithograph|drypoint|aquatint|mezzotint|engraving|woodcut|screenprint|serigraph|poster|sculpture|bronze|marble|stoneware|assemblage|object|objet|box assemblage|rayograph)\b/i;
  if (artSignal.test(t)) return false;

  // Engineering/technical diagram noise (NYPL diagrams, manuals) — not surrealist artworks.
  if (/\b(diagram|schematic|cylinder|horsepower|h\.?p\.?|air-?cooled|motor|engine|patent|specification|blueprint|technical|mechanical|wiring)\b/i.test(t)) return true;

  // Architectural / plan / section drawings that library collections surface under broad tags.
  if (/\b(section|cross-?section|longitudinal\s+section|ground\s+plan|site\s+plan|plan\b|elevation|sketch\s+section|blockhouse)\b/i.test(t)) return true;

  // Natural history / botanical plates (Yale plates with Latin binomials, 1800s) mis-tagged.
  if (/\b(plate|pl\.|tab\.|tav\.)\s*(?:[ivxlcdm]+|\d+|\[[a-z]\])\b/i.test(t) &&
      /\b[a-z]{3,}\s+[a-z]{3,}\b/i.test(t)) return true;
  if (/\b(aquilegia|trillium|erythronium|dicentra|geranium|trientalis|castilleia|orchis|arum|rudbeckia|lilium|campanula|cypripedium|rosa|pentstemon|helonias)\b/i.test(t)) return true;

  // Documentary “corpse / burial” content that slips through when a backend mis-tags.
  if (/\bcorpse\b|\bburial\b|\bcarrying\s+corpse\b|\bfuneral\b|\bgravesite\b/i.test(t)) return true;

  // Hard-drop library/admin/document records when no artwork signal is present.
  if (/\b(agreement|concession|contract|documents?|paperwork|minutes|report|memorandum|correspondence|letterhead|inc\.|incorporated|bylaws|financial|invoice|catalogue\s+record|finding\s+aid)\b/i.test(t)) return true;
  if (/\b(leaflet|pamphlet|brochure|press\s+release|programme|program|prospectus|circular)\b/i.test(t)) return true;
  if (/\b(books?|journals?|pamphlets?|periodical|magazine|newspaper|text)\b/i.test(t)) return true;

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
  // Exodus / Pharaoh bible illustration clusters (not Ancient Egyptian artefacts).
  // These rows match on "pharaoh" but are typically Christian prints / Biblia Pauperum sheets.
  if (/\b(pharaoh(?:'s)?\s+army|submersion of pharaoh|drowned in the red sea|red sea)\b/i.test(t) &&
      /\b(moses|exodus|biblia pauperum|bible of the poor|christ\b|baptism|caiaphas|canaan)\b/i.test(t) &&
      !_egyptPositiveRe.test(t)) return true;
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
 * Slavic (Antiquity · Myth & Early Art): MUST_MATCH includes "vasnetsov", "firebird", etc. — matches 1917 costume plates,
 * Pontiac Firebird cars, Cypriot "polished ware", FSA Polish farmers, Orthodox stamps, and Moscow school photos.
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

  // Pontiac Firebird and car-spotter photos — "firebird" MUST_MATCH hits the GM model, not Жар-птица
  if (/\bpontiac\b/i.test(t)) return true;
  if (/\bfirebird\b/i.test(t) && /\b(19|20)\d{2}\b/.test(t) && /\b(convertible|formula|coupe|hamptons|flickr|sv1ambo|sicnag|facemepls|nakhon100|gjerdingen|alfvanbeem|czmarlin|bull-doser|don o'brien|guillaume vachey|robert stinnett|jeremy from sydney|greg gjerdingen|sheba_also|queensland|netherlands|dutch licence|license plate|licence plate|missouri|ohio|kentucky|new zealand|chile|australia|willmar|concrete washington|piketon|port chester|alameda|the hague)\b/i.test(t)) return true;
  if (/\bqueensland firebird\b/i.test(t)) return true;

  // Mediterranean / Getty Bronze Age — "Red(-)Polished Ware" is Cypriot prehistory, not Slavic (metadata often omits "Cyprus")
  if (/\bred[- ]polished ware\b/i.test(t) && !/\bslavic\b/i.test(t)) return true;

  // Pskov school Orthodox icons & Civil War photos — former search terms "pskov icon" / "moscow school icon" trained APIs on the wrong class
  if (/\bpskov red guard\b/i.test(t) || /\bred guard\b.*\bpskov\b/i.test(t)) return true;
  if (/\bpskov\b/i.test(t) && !hasSlavicMythFolkSignal(t) && !hasSlavicArchaeologyOrMaterialSignal(t) &&
      /\b(icon|icona|ikona|christ|battesimo|saints?\b|nativity|salome|annunciation|prorok|euphrosynus|descent into hell|harrowing|google art|porcelain plate|regiment|vladimir.*christ|paraskeva|s\.george)/i.test(t)) return true;

  // National Library of Poland ephemera — concert programmes at Corpus Christi, etc. (not pagan material culture)
  if (/\bpolona\b/i.test(t) && /\b(corpus christi|brixton|polish art songs|polish social centre)\b/i.test(t)) return true;

  // Contemporary Romanian duo — common Princeton false positive on "Slavic" adjacent metadata
  if (/\bgert (and|&) uwe tobias\b/i.test(t)) return true;

  // Indigenous Siberian / Pacific — not East Slavic culture
  if (/\bnivkh\b/i.test(t) || /\bfish-skin festival coat\b/i.test(t)) return true;

  // Weed / US geography noise on "Russian"
  if (/\brussian thistle\b/i.test(t) && /\b(south dakota|pennington)\b/i.test(t)) return true;
  if (/\bcolorado river\b/i.test(t) && /\bsand (sculpture|carved|polished)\b/i.test(t)) return true;
  if (/\bwoman polishing pottery\b/i.test(t) && !/\bslavic\b/i.test(t)) return true;

  // FSA / documentary — Polish emigrants in North America (not Slavic religion or myth)
  if (/\bpolish\b/i.test(t) && /\b(connecticut|windsor locks|fsa clients|tobacco farmers|day laborer|saxony)\b/i.test(t)) return true;

  // WWI battle prints — "Russian army" without Slavic myth or archaeology
  if (/\berzurum\b/i.test(t) && /\b1916\b/i.test(t)) return true;

  // Abstract Bauhaus-era portfolios — not Slavic subject matter
  if (/\bkandinsky\b/i.test(t) && /\bklänge|klange\b/i.test(t)) return true;

  // Christian missionary / Old Church Slavonic literacy — opposite of "pre-Christian" brief
  if (/\bproglas\b/i.test(t)) return true;
  if (/\bcyril and methodius\b/i.test(t) || /\balphabet of cyril\b/i.test(t)) return true;

  // Repin / secular music — "Slavic" in a national-composer sense only
  if (/\bslavic composers\b/i.test(t)) return true;

  // Illustrated chronicle / Muscovite history painting — Christian medieval East Slavic state, not pagan
  if (/\bfacial chronicle\b/i.test(t)) return true;

  // Orthodox liturgical calendars and hagiography (common Commons bulk)
  if (/\bmenalogical\b/i.test(t)) return true;
  if (/\bicon of (saint|sts\.|the blessed|aaron|george|basil|catherine)\b/i.test(t) && !hasSlavicMythFolkSignal(t)) return true;
  if (/\bsaint-athanasius-of-alexandria\b/i.test(t) || /\bathanasius of alexandria\b/i.test(t)) return true;
  if (/\bquadripartite icon of the mother of god\b/i.test(t)) return true;
  if (/\bpresentation of the virgin in the temple\b/i.test(t) && /\bburning bush\b/i.test(t)) return true;

  // Soviet / Russian Federation postage ephemera — Kremlin views, cannons, etc. (not folklore sheets)
  if (/\b(the soviet union|russia)\b/i.test(t) && /\bstamp\b/i.test(t) && !/(fairy tale|folklore|vasilisa|bilibin|zhar|firebird|skazk)/i.test(t)) return true;
  if (/\b(russian post|russia\s+19\d{2}|russia\s+20\d{2})\b/i.test(t) && /\bstamp\b/i.test(t) && !/(fairy tale|folklore|vasilisa|bilibin|zhar|skazk)/i.test(t)) return true;
  if (/\bseals of russia\b/i.test(t)) return true;

  // Modern school documentary photos (metadata often contains "Moscow" + "Russia")
  if (/\bhistory of school education in moscow\b/i.test(t)) return true;
  if (/\bexperimental schools in moscow\b/i.test(t)) return true;
  if (/\bmoscow childs in school\b/i.test(t)) return true;
  if (/\bstudents of moscow choir school\b/i.test(t)) return true;
  if (/\bmoscow\b/i.test(t) && /\b(school|choir|childs)\b/i.test(t) && !hasSlavicMythFolkSignal(t) && !hasSlavicArchaeologyOrMaterialSignal(t)) return true;

  // Gzhel factory tourist kitsch — rockets, etc.
  if (/\bgzhel\b/i.test(t) && /\brocket\b/i.test(t)) return true;

  // Tourist church snapshot (Bulgaria) — not Slavic pagan material
  if (/\bsaint sofia church which gives the name to the city\b/i.test(t)) return true;

  // German defensive earthwork survey — "Venzer" false Slavic hits
  if (/\bvenzer wall\b/i.test(t)) return true;

  // East Slavic Theotokos / church miracle icons — Christian cult objects (NYPL "znameniia… bogoroditsy", etc.)
  if (/(bogorodits|bogorodic|presviatyia|znameniia.*bogorod|theotokos)/i.test(t) && !hasSlavicMythFolkSignal(t)) return true;

  // Macedonian / Balkan Orthodox church wall painting series — not Slavic paganism
  if (/\bst\.\s*demetrius church\b/i.test(t) && /\bmarkova sušica|markova susica/i.test(t)) return true;

  // Imperial Russian decorative silver & enamel (Rückert, Fabergé-adjacent tableware) — not religious subject matter
  if (/\brückert|ruckert\b/i.test(t) && /\b(tea|caddy|strainer|tongs|fork|teapot|creamer|sugar|bowl|basket|service|cigar|snuff|pill|enamel|silver)\b/i.test(t)) return true;

  // Philately, banknotes, postal ephemera — Russia/Soviet bulk on Commons (rescue folklore / fairy-tale issues)
  if (/\b(banknote|commemorative coin|philatelic|plate error.*stamp|r-cover|postal cover)\b/i.test(t) && /\b(russia|soviet|ussr|росси|empire-)/i.test(t)) return true;
  if (/\b(stamp of russia|russia stamp|moscow russia.*stamp|russia-denmark|russia estonia|russia-thailand|ussr commemorative|cpa\s+[0-9]{4})\b/i.test(t) &&
      !/(folk tale|fairy tale|vasilisa|finist|firebird|feather of finist|lubok|skazk|bilibin|nesting|balalaika)/i.test(t)) return true;
  if (/\b(stamp|stamps)\b/i.test(t) && /\b(russia|soviet|ussr)\b/i.test(t) &&
      /\b(alexy ii|patriarch|khalkhin gol|church of the intercession|nerl|vladimir oblast|millennium of russia|historians\.|klyuchevsky|ivan iii breaks|moscow russia.*199)\b/i.test(t)) return true;

  // "Bylina" substring false positives: airfield names, Polish sculptor surnames
  if (/\b(yakovlev|yak-\d+)\b/i.test(t) && /\bbylina\b/i.test(t)) return true;
  if (/\bmichał bylina\b/i.test(t) || /\bbylina \(cropped\)/i.test(t)) return true;

  // Dvořák ballet / theatre costume "Rusalka" — not the water spirit in folk belief
  if (/\brusalka\b/i.test(t) && /\b(lazaridis|stefanos|victoria.{0,40}albert.{0,20}science)\b/i.test(t)) return true;

  // H. J. Ford "Red Fairy Book" — pan-European fairy anthology, not specifically Slavic pagan material
  if (/\bred fairy book\b/i.test(t) && !/(russian|slavic|ivan|baba|kosche|firebird|vasilisa|romanov|mythology of all races)/i.test(t)) return true;

  // German Trachtenbuch / European costume plates — not East Slavic religion
  if (/\btrachtenbuch\b/i.test(t)) return true;

  // Islamic festival scene, Central Asia — unrelated to Slavic antiquity / myth intent
  if (/\bkurban bayram\b/i.test(t) && /\btashkent\b/i.test(t)) return true;

  // Radzivill Chronicle Christian hagiography leaves (still match "radzivil" substring)
  if (/(radzivill|radziwill)/i.test(t) && /\b(anthony of the caves|church of the tithes)\b/i.test(t)) return true;

  // Generic travel photography on Commons
  if (/\bdennis g\. jarvis\b/i.test(t) || /\bdgj_\d+/i.test(t)) return true;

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

// ── Antique Maps positive-signal regex ───────────────────────────────────────
var _mapsPositiveRe = /\b(map|atlas|cartograph|portolan|mappa\s*mundi|planisphere|mercator|ortelius|blaeu|ptolem|saxton|gastaldi|coronelli|arrowsmith|senex|rocque|morden|hondius|jansson|ogilby|braun\s+hogenberg|civitates|de\s+wit|topograph|cadastr|tithe\s+map|enclosure\s+map|sea\s+chart|portolan|compass\s+rose|wind\s+rose|cartouche|terra\s+incognita|terra\s+australis|waldse[eu]m[üu]ller|waldseemul|fra\s+mauro|behaim|cantino|caverio|piri\s+reis|idrisi|cresques|catalan\s*atlas|mappa\s*mund|mappaemundi|navigation\s+chart|sea\s+atlas|globe\s+gore|planisph|nautical\s+chart|rhumb\s+line|john\s+rocque|speed\s+theatre|john\s+speed|william\s+roy|ordnance\s+survey)\b/i;

// Lenient positive set for maps — broader than _mapsPositiveRe, used in the strict
// positive requirement so legitimate but less-tagged results still pass.
var _mapsLenientPositiveRe = new RegExp(
  '\\b(' + [
    // Core cartographic nouns
    'maps?','atlas','charts?','cartograph','portolan','mappa','planisphere',
    'planisph','mappemonde','topograph','cadastr','veduta',
    // Named cartographers / publishers (all high-signal, rarely appear in non-map contexts)
    'ortelius','blaeu','mercator','ptolem','saxton','ogilby','hondius',
    'jansson','coronelli','gastaldi','arrowsmith','senex','rocque','morden',
    'waldse','cantino','caverio','cresques','idrisi','piranesi','schedel',
    'hogenberg','merian','braun','geographicus','bellin','ribeiro','ribero',
    'delisle','sanson','bowen','jaillot','mortier','coronell','coronelli',
    'tallis','kitchin','thornton','dampier','flinders',
    // Specific cartographic phrases / features
    'rhumb','cartouche','compass\\s+rose','wind\\s+rose',
    'terra\\s+incognita','terra\\s+australis','sea\\s+chart','pilot\\s+book',
    'rhumb\\s+line','nautical\\s+chart','sea\\s+atlas','ordnance\\s+survey',
    'mappa\\s+mundi','tabula\\b','orbis\\s+terrarum',
    // French/German/Italian map-title signals
    // bare "carte" covers Carte D'Europe, Carte de l'Asie, Carte statistique, etc.
    'carte\\b',
    'plan\\s+(?:de|du|des)',
    // English "plan of [place]" — town plans, city plans, port plans etc.
    'plan\\s+of\\s+(?:town|city|port|harbour|harbor|parish|the\\s+(?:city|town|port|harbour|harbor))',
    'karte\\b',
    // Nuremberg Chronicle city views
    'liber\\s+cronic','nuremberg\\s+chronicle',
  ].join('|') + ')',
  'i'
);

/**
 * Noise guard for Antique Maps & Cartography (theme: maps).
 *
 * Primary defence: STRICT POSITIVE REQUIREMENT.
 * Maps terms contain hundreds of common English words (engraved, coloured,
 * printed, plate, chart, etc.) that match museum metadata broadly. Rather than
 * trying to block every false-positive pattern, we require at least one clear
 * cartographic signal in the result text. Anything without such a signal is
 * rejected immediately, before the specific rules below are even consulted.
 */
function antiqueMapsNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // ── STRICT POSITIVE REQUIREMENT ──────────────────────────────────────────
  // If no cartographic signal appears in the result metadata at all, reject.
  if (!_mapsPositiveRe.test(t) && !_mapsLenientPositiveRe.test(t)) return true;
  // ─────────────────────────────────────────────────────────────────────────

  // Photographic "carte de visite" portrait format — matched via bare "carte" in lenient positive
  if (/\bcarte\s+de\s+visite\b/i.test(t)) return true;

  // Cotton mill / textile factory photos (Lewis Hine archive etc.)
  if (/\bcotton\s+(mill|factory|spinner|doffer|weaving|manufactur)/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  if (/\b(doffer|spinning\s+frame|mule\s+room|warping\s+machine|warp\s+beam)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Modern literary / portrait photography matched on "thomas"
  if (/\b(dylan\s+thomas|thomas\s+hardy|bill\s+brandt|egdon\s+heath)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Modern town planning / ward maps (municipal lot plans, zoning)
  if (/\bplanning\s+map\b/i.test(t) && /\b(ward|zoning|municipal|by-?law|lots?\s+are\s+outlined|streets\s+and\s+lots)\b/i.test(t)) return true;

  // Acupuncture / moxa charts (Wellcome) — "chart" in title but medical, not cartographic
  if (/\b(acu.?mox|acupuncture\s+chart|moxa\s+chart|meridian\s+channel|shaoyin|shaoyang|taiyin|taiyang|renmai|jueyin)\b/i.test(t)) return true;

  // V&A Science — Thomas Kitchin as general printmaker, not the cartographer Thomas Kitchin
  // NB: V&A data has a typo "Book fo Masks" instead of "Book of Masks"
  if (/\bnew\s+book\b.*\bmasks\b|\bkitchin\s+stuff\b/i.test(t)) return true;
  if (/\belizabeth\s+rowe\b/i.test(t) && /\bkitchin\b/i.test(t)) return true;

  // Ottoman architecture matched on "ottoman cartography" term
  if (/\b(mosque|tekiyeh|tekîyeh|sultan\s+selim\s+mosque|süleymaniye)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // War / military photographs with no cartographic signal
  if (/\b(russo.japanese\s+war|boer\s+war|wounded\s+soldiers?\s+stretcher|hospital\s+ship.*wound)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Balloon / aviation with no map signal
  if (/\bballoon\b/i.test(t) && /\b(saladin|coxwell|templ[e]?r|meteorolog|seaford|bridport)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Pilot boats and aviation training — "pilot book" is a nautical term but pilot boats are vessels
  if (/\bpilot\s+(boat|cutter|vessel)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  if (/\b(how\s+to\s+become\s+(a\s+)?.*pilot|trainee\s+pilot.*eye)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  // RMG pilot vessel entries (e.g. "BOAT, PILOT RMG J7320"; "PILOT 1879 RMG J6730 lower deck plan")
  if (/\b(boat,\s*pilot|pilot\s+rmg|rmg\s+j\d{4}|pilot\s+\d{4}\s+rmg|lower\s+deck\s+plan)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Photographic city panoramas (Flickr/modern sources) — not historical engraved panoramic views
  if (/\bpanorama\b/i.test(t) && /\b(panel\s*\d|muybridge|california\s+st\.?\s+hill|baalbec|guadalajara|zacatecas|doubles\s+exhibition\s+match|championships.*panorama|panorama.*championship)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  // Brisbane 1930 photographic city view (matched via "maritime" from "atlas maritimus")
  if (/\bbrisbane\s+city\s+hall\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Natural history books / bird illustrations matched via "atlas" or "chart" (Selby, etc.)
  if (/\b(natural\s+history\s+(of\s+)?parrot|history\s+of\s+british\s+forest|parrots.*selby|selby.*parrot)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Egyptian / classical bronze sculptures matched on "ancient" or place terms
  if (/\b(isis\s+and\s+horus|horus.*bronze|ancient\s+egyptian\s+bronze)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Portrait of Deliverance Mapes Waldo (MFA Boston) — "mappa" matched via stemming
  if (/\b(deliverance\s+mapes|mapes\s+waldo)\b/i.test(t)) return true;

  // Wellcome ethnographic / colonial illustrations with no map signal
  if (/\b(gran\s+chaco|lengua\s+indians|medicine\s+man.*chaco)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  if (/\b(carnival\s+at\s+cuzco|cuzco.*clyster|clyster.*cuzco)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  if (/\bme-na-wa\b.*\bcreek\s+indian\b|\bcreek\s+indian\b.*\blithograph\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  if (/\bfeathered\s+headdress\b.*\brepresenting\s+america\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;
  if (/\bfive\s+men\s+beating\b|\bbeating\s+.*\bwomen\b.*\bethiopia\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Wellcome religious engravings with no map signal
  if (/\b(three\s+kings.*ordered.*dream|saint\s+teresa.*purgatory|holy\s+family.*walk.*egypt|mary.*joseph.*egypt.*infant)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Voyage of the Sable Venus (Wellcome) — matched on "voyage" / "africa" tokens
  if (/\bsable\s+venus\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Bedlam / asylum illustrations matched on broad terms
  if (/\b(bethlem|bedlam)\s+(hospital|royal\s+hospital)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Engineering / sewage specifications matched on "smith" from "William Smith strata"
  if (/\b(bazalgette|deodori[sz]ing.*sewage|manufacturing\s+manures\s+from\s+sewage)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Historical battle woodcuts matched on "voyage" (e.g. "Voyage of the White King Against the Turks")
  if (/\bvoyage\s+of\s+the\s+(white\s+king|black\s+king)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // KKK rally / corn scale photographs
  if (/\b(kkk\s*rally|burning\s+cross.*rally|scale\s+of\s+tall\s+corn)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // I.T. Bowen's Lithographic Establishment portraits — Native American lithograph series
  // matched via "bowen" from "Emanuel Bowen atlas"
  if (/\bi\.?\s*t\.?\s*bowen\b|\bbowen.*lithographic|\blithographic\s+establishment.*philadelphia/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Turner "Liber Studiorum" landscape etchings — matched via "liber" from "Liber Cronicarum"
  if (/\bliber\s+studiorum\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Redouté botanical prints — matched via "pierre" from "Pierre Desceliers / Pierre Mortier"
  if (/\bpierre\s+joseph\s+red|redout[eé]\b|\bliliac[eé]es\b|\bfritillaria\b|\berica\s+fulgida\b|\bgloriosa\s+superba\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Lavoisier portrait by Jacques Louis David — matched via "louis" from "Louis Renard sea atlas"
  if (/\blavoisier\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Military service records / congressional portraits matched on "kitchin" surname
  if (/\bmilitary\s+service\s+record.*kitchin|kitchin.*infantry|kitchin.*enlistment|kitchin.*\bpvt\b|claude\s+kitchin\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  // Wellcome chemical analysis paper: "Terra Australis" (a New South Wales mineral, not a continent)
  // Unconditional — the phrase "terra australis" appears in _mapsPositiveRe so bypass must be skipped
  if (/\bearthy\s+substance.*terra\s+australis|\bsydneia\s+or\s+terra\s+australis/i.test(t)) return true;

  // V&A "Untitled" jewelry / accessory / decorative objects with no cartographic signal
  if (/\b(belt\s+clasp|pair\s+of\s+bracelets?|circus\s+mug|sepulchral\s+monument|thumb\s+ring|snuff[\s-]+bottle|fukusa|amitabha|mahabodhi\s+temple|bodhgaya|baman\s+and\s+bali)\b/i.test(t) && !_mapsPositiveRe.test(t)) return true;

  return false;
}

// ── Spanish Golden Age positive-signal regex ─────────────────────────────────
var _spanishGoldenAgePositiveRe = /\b(vel[aá]zquez|velazquez|zurbar[aá]n|zurbaran|murillo|ribera|el\s+greco|grecos?|goya|bod[eé]g[oó]n|siglo\s+de\s+oro|golden\s+age|retablo|escorial|seville|sevilla|valladolid|alcázar|alcazar|habsburg|prado|alonso\s+cano|coello|pacheco|carreño|careno|juanes|ribalta|mor[ae]les|mon[tañ]+[eé]s|gregorio\s+fern[aá]ndez|pedro\s+de\s+mena|theotok[oa]poulos|domenikos|cal[dé]ron|lope\s+de\s+vega|quevedo|cervantes|don\s+quixote|quijote|inquisici[oó]n|auto.da.f[eé]|spanish\s+baroque|spanish\s+painting|spanish\s+golden)\b/i;

/**
 * Noise guard for Spanish Golden Age (theme: spanish_golden_age).
 * Rejects modern church photos triggered by "holy" from "Murillo Holy Family",
 * modern geograph.org.uk photos, theatre photos matched on "spanish", etc.
 */
function spanishGoldenAgeNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // geograph.org.uk modern landscape/architecture photos without artist signal
  if (/geograph\.org\.uk/i.test(t) && !_spanishGoldenAgePositiveRe.test(t)) return true;

  // Modern church buildings matched on "holy" or "trinity"
  if (/\b(holy\s+trinity|church\s+of\s+the\s+holy|sacred\s+trinity|trinity\s+church|trinity\s+college|trinity\s+hall)\b/i.test(t) && !_spanishGoldenAgePositiveRe.test(t)) return true;

  // Theatre/ballet/dance performance photos matched on "spanish"
  if (/\bspanish\s+(guise|dance|dancer|costume|ballet|flamenco\s+show|folk\s+dance)\b/i.test(t) && !_spanishGoldenAgePositiveRe.test(t)) return true;
  if (/\b(bolm|nijinsky|diaghilev)\b/i.test(t) && !_spanishGoldenAgePositiveRe.test(t)) return true;

  return false;
}

// ── Impressionist art positive-signal regex ──────────────────────────────────
var _impressionistPositiveRe = /\b(monet|renoir|degas|pissarro|sisley|manet|morisot|cassatt|caillebotte|bazille|liebermann|lieberman|s[ie]l[ei]vogt|corinth|sorolla|hassam|twachtman|sargent|kroyer|kr[øo]yer|skagen|sickert|steer|bonnard|vuillard|s[eé]rusier|toulouse.lautrec|lautrec|c[eé]zanne|van gogh|gauguin|seurat|signac|pointill|impressi[ov]|plein.air|en plein|post.impressi|nabi|synthetism|cloisonnism|argent[eu]il|giverny|nymph[eé]as)\b/i;

/**
 * Noise guard for Impressionism (theme: impressionism).
 * Rejects modern recreational photography that matches on generic words
 * extracted from multi-word Impressionist terms ("boating" from "Renoir
 * luncheon boating party", "dance" from "Renoir dance city", etc.).
 */
function impressionismNoiseReject(text) {
  var t = (text || '').toLowerCase();

  // Always reject: modern safety campaigns, geograph geography photos, modern events
  if (/national safe boating week/i.test(t)) return true;
  if (/\bgeograph\.org\.uk\b/i.test(t) && !_impressionistPositiveRe.test(t)) return true;

  // Reject modern boating / recreation without any impressionist signal
  if (/\bboating\b/i.test(t) && !_impressionistPositiveRe.test(t)) {
    if (/\b(lake|harbour|harbor|center|centre|club|week|safety|lifejacket|boat\s+harbor|model\s+boating|regent|vessel)\b/i.test(t)) return true;
  }

  // Reject modern dance venues / events without impressionist signal
  if (/\bdance\b/i.test(t) && !_impressionistPositiveRe.test(t)) {
    if (/\b(hall|floor|area|street\s+dance|nightclub|taipei|city\s+hall|toledo|white\s+city|postcard)\b/i.test(t)) return true;
  }

  // Reject modern event / crowd photography without impressionist signal
  if (/\b(proclamation\s+ceremony|aquatics\s+manager|inflat[ei].*lifejacket|henderson\s+aquatics)\b/i.test(t)) return true;

  return false;
}

// ── North American Indigenous noise guard ─────────────────────────────────────
// Strict positive requirement: result must contain at least one genuine
// Indigenous cultural signal (tribe name, art form, or cultural object).
// Rejects European medical works, Asian sculpture, Muybridge motion studies,
// and anything else that matches only on generic "North American" geography.
var _northAmericanPositiveRe = new RegExp(
  'navajo|haida|tlingit|lakota|sioux|pueblo|hopi|\\binuit\\b|yupik|tsimshian' +
  '|kwakwaka|bella.coola|coast.salish|nuu.chah|nez.perce|blackfoot|blackfeet' +
  '|anishinaabe|ojibwe|cherokee|apache|comanche|cheyenne|iroquois|mohawk|oneida' +
  '|seneca|seminole|kiowa|pawnee|shoshone|mimbres|zuni|hopi|acoma|taos|san.ildefonso' +
  '|totem.pole|kachina|beadwork|quillwork|wampum|parfleche|moccasin|chilkat' +
  '|ledger.art|ledger.drawing|winter.count|sand.painting|dream.catcher' +
  '|birch.?bark|birchbark|catlinite|pipestone|argillite|porcupine.quill' +
  '|northwest.coast.formline|northwest.coast.art|plains.indian|great.plains.art' +
  '|inuit.soapstone|inuit.ivory|inuit.walrus|inuit.print|inuit.amulet' +
  '|pueblo.kiva|kiva.mural|potlatch|sweat.lodge|sun.dance|ghost.dance|peyote' +
  '|native.american|american.indian|first.nations|indigenous.north.american' +
  '|cahokia|hopewell|mound.builder|effigy.mound|serpent.mound|anasazi|chaco' +
  '|hohokam|mogollon|fremont.rock.art|mesa.verde|canyon.de.chelly|petroglyph' +
  '|northwest.coast|plains.buffalo|buffalo.robe|horse.stealing|ledger.book' +
  '|pomo.basket|california.basket|medicine.wheel|vision.quest|thunderbird.totem',
  'i'
);

// ── Mesoamerican / pre-Columbian Americas noise guard ─────────────────────────
// "codex" in search terms matches European medieval manuscripts (Codex Manesse, cpg848).
// Word-bounded tokens avoid Iximaya / Mexican R.R. substring false positives.
var _mesoamericanBoundedPositiveRe = new RegExp(
  '\\baztec\\b|\\bmaya\\b|\\bmayan\\b|\\bolmec\\b|\\bzapotec\\b|\\bmixtec\\b|\\bteotihuacan\\b|\\btoltec\\b' +
  '|\\bmesoamerica\\b|\\bmesoamerican\\b|\\bpre[- ]?columbian\\b|\\binca\\b' +
  '|huitzilopochtli|quetzalcoatl|tlaloc|coatlicue|xipe\\s+totec' +
  '|chichen\\s+itza|\\btikal\\b|\\bpalenque\\b|\\btenochtitlan\\b|templo\\s+mayor|feather\\s+mosaic' +
  '|turquoise\\s+mosaic|ball\\s*game|ballgame|codex\\s+mendoza|mendoza\\s+codex' +
  '|dresden\\s+codex|borgia\\s+codex|nuttall\\s+codex|mixtec\\s+codex|aztec\\s+codex|maya\\s+codex' +
  '|central\\s+america|\\bmexico\\b|\\bguatemala\\b|yucat[aá]n|\\bobsidian\\b|jade\\s+mesoamerican' +
  '|zapotec\\s+funerary|olmec\\s+colossal|colossal\\s+head',
  'i'
);

var _mesoamericanPseudohistoryHardRe =
  /\biximaya\b|mayaboon|lilliputian|pagan\s+temple|worship\s+of\s+the\s+aztecz|mexitli\s+hieroglyphics/i;

var _europeanMedievalManuscriptHardRe =
  /\b(codex\s+manesse|liederhandschrift|minnesang|minnesänger|rolandslied|sachsenspiegel|cod\.\s*pal\.\s*germ|palatina\s+digital|heidelberger\s+lieder|gro[eß]e\s+heidelberger)\b/i;

var _europeanMedievalCodexHardRe =
  /codex\s+manesse|gro[eß]e\s+heidelberger\s+liederhandschrift|liederhandschrift|cpg\s*848|cpg848|bibliotheca\s+palatina|digi\.ub\.uni-heidelberg\.de\/diglit\/cpg848/i;

function mesoamericanHasBoundedPositive(text) {
  if (!text) return false;
  return _mesoamericanBoundedPositiveRe.test(String(text).toLowerCase());
}

function mesoamericanPreColumbianNoiseReject(text) {
  if (!text) return true;
  var t = String(text).toLowerCase();

  if (_europeanMedievalCodexHardRe.test(t)) return true;
  if (/\bdigi\.ub\.uni-heidelberg\.de\b/i.test(text) && /\b(cpg\s*848|cpg848|manesse|liederhandschrift)\b/i.test(t)) return true;
  if (/\/cpg848\b|\/diglit\/cpg848/i.test(t)) return true;
  if (_mesoamericanPseudohistoryHardRe.test(t)) return true;
  if (_europeanMedievalManuscriptHardRe.test(t)) return true;

  var hasPositive = mesoamericanHasBoundedPositive(text);

  if (/\bclassical\s+statue\b/i.test(t) || /\bnude\s+male\s+in\s+landscape\b/i.test(t)) {
    if (!hasPositive) return true;
  }

  if (/\b(figurin|skulptur)\b/i.test(t) && /\bfigur\b/i.test(t) && /\bfigure\b/i.test(t) && !hasPositive) return true;

  if (/\bcodex\b/i.test(text)) {
    if (!hasPositive) return true;
    if (/\b(manesse|heidelberg|vaticanus|ottonian|tr[eè]s\s+riches|lindisfarne|book\s+of\s+kells|gospels?\s+of\s+saint)\b/i.test(t) &&
        !/\b(mendoza|dresden|borgia|nuttall|fej[eé]rv[aá]ry|aztec|maya|mixtec|zapotec)\b/i.test(t)) {
      return true;
    }
  }

  if (/\b(psalter|book\s+of\s+hours|gospel\s+book|missal|breviary|gradual|antiphonary|evangeliary|romanesque\s+manuscript|gothic\s+manuscript)\b/i.test(t) &&
      !hasPositive) {
    return true;
  }

  if (/\b(zoomorphic\s+initial|historiated\s+initial|miniature\s+from\s+the)\b/i.test(t) && !hasPositive) return true;

  return false;
}

function northAmericanIndigenousNoiseReject(text) {
  if (!text) return true;
  var t = text.toLowerCase();
  // Must contain at least one genuine Indigenous cultural signal
  if (!_northAmericanPositiveRe.test(t)) return true;
  // Reject obvious European/Asian/medical false positives even if they pass the positive test
  // (e.g. "Native American Medical Journal" could have a positive hit but be a book)
  if (/recueil|anatomie|anatomy|anatomical|muybridge|collotype|etching by.*gamelin|nagaraja|guardstone|sri.lanka|buddhist|hindu.temple|indian.subcontinent|mughal|persian.miniature|chinese.painting|japanese.woodblock|korean.art|african.mask|pacific.island|polynesian|melanesian|aboriginal.australian/i.test(t)) return true;
  return false;
}

// ── Animals in Art noise guard ────────────────────────────────────────────────
// Three tiers:
//  1. Strong unambiguous signals (bestiary, Audubon, Scythian, Bastet, etc.) → accept
//  2. Unambiguous animal names not used as surnames (lion, elephant, etc.) → accept
//  3. Ambiguous names (bear/fox/wolf/crane/bull etc.) → need art-medium co-occurrence
// Rejects: "Bear Grylls", "Portrait of Lord Crane", "bull market", "Papal Bull", etc.

// Tier 1: high-specificity compound/proper-noun signals
var _animalStrongRe = /bestiary|Physiologus|Aberdeen\s+Bestiary|Rochester\s+Bestiary|Audubon|George\s+Stubbs|Rosa\s+Bonheur|Paulus\s+Potter|\bGesner\b|\bBuffon\b|\bMuybridge\b|\bMerian\b|\bHaeckel\b|John\s+Gould|Edward\s+Lear|Beatrix\s+Potter|Grandville|Lascaux|Altamira|Chauvet|cave\s+(?:painting|art)|Scythian\s+(?:animal|gold|art|style)|animal[- ]style|zoomorphic|\bfalconry\b|\bkitsune\b|\btanuki\b|\bnetsuke\b|\baquamanile\b|totem\s+(?:animal|pole)|Apis\s+bull|\bBastet\b|\bSobek\b|\bAnubis\b|Horus\s+falcon|Thoth\s+(?:ibis|baboon)|\bscarab\b|tauroctony|Minoan\s+bull|bull\s+leaping|Assyrian\s+lion|hunting\s+carpet|bird\s+of\s+paradise|\bequestrian\b|\bouroboros\b|\bfenghuang\b|\bqilin\b|\bkirin\b|\bshishi\b|\bkomainu\b|Watson\s+and\s+the\s+Shark|Copley\s+shark|Jakuchu|Maruyama\s+Okyo|Hondecoeter|Aelbert\s+Cuyp|Pieter\s+Boel|Jan\s+Fyt|D\xFCrer.{0,80}hare|hare.{0,80}D\xFCrer|D\xFCrer.{0,80}rhinoceros|rhinoceros.{0,80}D\xFCrer|\bcameo\b|\bintaglio\b|\bglyptic\b|Book\s+of\s+Kells|Hunt\s+of\s+the\s+Unicorn|Bayeux\s+tapestry|mosaic\s+pavement|natural\s+history\s+plate|zoological\s+illustration|ornithology\s+plate|fauna\s+illustration|\bLuristan\b|\bOrdos\b|Pictish\s+beast|\bMoche\b|\bNasca\b|Benin\s+bronze|Ife\s+bronze|Fang\s+mask|Inuit\s+carving|Northwest\s+Coast\s+totem|petroglyph|rock\s+art\s+animal|marginalia\s+animal|drolleries\s+manuscript|menagerie\s+illustration|dead\s+game\s+still\s+life|animal\s+locomotion/i;

// Hard rejects: non-art, idioms, modern junk (checked before tier 2/3 accept)
var _animalWeakRejectRe = /\bveterinary\b|\btaxidermy\s+specimen\b|\banimal\s+rights\b|\blivestock\s+market\b|\bpoultry\s+farm\b|\bzoo\s+entrance\b|\bwildlife\s+camera\s+trap\b|\bbull\s+market\b|\bpapal\s+bull\b|\bgolden\s+bull\b(?!\s+leaping)|\bconstruction\s+crane\b|\bcrane\s+(?:hoist|machine|operator)\b|\bseal\s+of\s+approval\b|\bwax\s+seal\s+document\b|\bBear\s+Grylls\b/i;

// Tier 2: unambiguous animal names (rarely used as human surnames)
var _animalClearRe = /\blion\b|\btiger\b|\bleopard\b|\bcheetah\b|\bjaguar\b|\bpuma\b|\bcougar\b|\blynx\b|\belephant\b|\brhinoceros\b|\bhippopotamus\b|\bpeacock\b|\bpeahen\b|\bheron\b|\bstork\b|\bibis\b|\bpelican\b|\btoucan\b|\bmacaw\b|\bparrot\b|\bcockatoo\b|\bowl\b|\bosprey\b|\bkestrel\b|\bserpent\b|\bcobra\b|\bviper\b|\bpython\b|\basp\b|\bcrocodile\b|\balligator\b|\bcaiman\b|\bchameleon\b|\bbutterfly\b|\bdragonfly\b|\bcicada\b|\blocust\b|\bdolphin\b|\bwhale\b|\boctopus\b|\bcuttlefish\b|\bwalrus\b|\bbison\b|\baurochs\b|\bmammoth\b|\bmastodon\b|\bzebra\b|\bgiraffe\b|\bgorilla\b|\bchimpanzee\b|\bdodo\b|\bnarwhal\b|\bthylacine\b|\bkangaroo\b|\bwallaby\b|\bplatypus\b|\bkoala\b|\bcamel\b|\bllama\b|\balpaca\b|\bcondor\b|\bjellyfish\b|\bscorpion\b|\bscarab\b/i;

// Tier 3: ambiguous names — also used as surnames or in non-animal idioms
var _animalAmbigRe = /\b(?:bear|wolf|fox|crane|hare|raven|crow|hawk|bull|deer|stag|cat|dog|horse|eagle|swan|dove|duck|seal)\b/i;

// Art-medium terms that disambiguate ambiguous animal names
var _artMediumForAnimalRe = /\b(?:painting|drawing|engraving|etching|print|woodcut|lithograph|watercolour|watercolor|illustration|mosaic|fresco|relief|miniature|manuscript|vase|ceramic|bronze|ivory|tapestry|embroidery|natural\s+history|album|plate|sculpture)\b/i;

// Portrait/title context where ambiguous animal name is likely a surname
var _titleContextRe = /\b(?:portrait|biography|autobiography|Lord|Lady|Sir|Mrs|Mr|Earl|Duke|Duchess|Baron|Governor|Colonel|Admiral|General|Captain|Princess?|Emperor)\b/i;

function animalsInArtNoiseReject(text) {
  if (!text) return true;
  if (_animalWeakRejectRe.test(text)) return true;
  // Tier 1: strong signal — accept immediately
  if (_animalStrongRe.test(text)) return false;
  // Tier 2: unambiguous animal name present
  if (_animalClearRe.test(text)) return false;
  // Tier 3: ambiguous animal name — require art medium, reject title/name context
  if (_animalAmbigRe.test(text)) {
    if (/\bbull\b/i.test(text) && /\b(?:papal|market|document|decree|privilege)\b/i.test(text)) return true;
    if (/\bcrane\b/i.test(text) && /\b(?:construction|machine|hoist|tower|operator)\b/i.test(text)) return true;
    if (_titleContextRe.test(text)) return true;
    if (_artMediumForAnimalRe.test(text)) return false;
    return true;
  }
  return true;
}


// ── Water & Maritime noise guard ─────────────────────────────────────────────
// Risk: "water", "wave", "current", "pool", "spring" in non-maritime contexts.
// Require at least one genuine maritime/water-art signal.
var _waterMaritimeStrongRe = /\bseascape\b|\bmarine\s+paint|\bmaritime\b|\bnautical\b|\bharbour\b|\bharbor\b|\bnaval\b|\bshipwreck\b|\bgalleon\b|\bfrigate\b|\btrireme\b|\bgalley\b|\bdhow\b|\bgondola\b|\bNeptune\b|\bPoseidon\b|\bTriton\b|\bNereid\b|\bAmphitrite\b|\bwhaling\b|\bregatta\b|\bvan\s+de\s+Velde\b|\bAivazovsky\b|\bWinslow\s+Homer\b|\bship\s+(?:of\s+the\s+line|portrait|painting|under\s+sail)\b|\bman-of-war\b|\bsea\s+battle\b|\bnaval\s+battle\b|\bsea\s+storm\b|\bstorm\s+at\s+sea\b|\bfishing\s+(?:boat|scene|smack)\b|\bfisherman\b|\bfishermen\b|\bcoastal\s+(?:scene|landscape)\b|\bport\s+(?:scene|view)\b|\bdock\s+scene\b|\bquayside\b|\bcanal\s+(?:scene|painting|barge)\b|\bwaterfall\b|\bwaterfalls\b|\bwatermill\b|\bice\s+skaters\b|\bfrozen\s+canal\b|\bNiagara\b|\bIguazu\b|\bVictoria\s+Falls\b|\bArctic\s+(?:expedition|ice|sea)\b|\bCaptain\s+Cook\b|\bColumbus\s+(?:voyage|fleet)\b|\bAkrotiri\s+fresco\b|\bMinoan\s+ship\b|\bPhoenician\s+(?:galley|warship)\b|\bgeobukseon\b|\bMaori\s+waka\b|\bHaida\s+(?:canoe|war)\b|\bInuit\s+kayak\b|\bumiak\b|\bscrimshaw\b|\bVaruna\b|\bGanga\s+goddess\b|\bYamuna\s+goddess\b|\bSuijin\b|\bLongwang\b|\bAegir\b|\bVodyanoy\b|\bSulis\b|\bCoventina\b|\bBattle\s+of\s+Actium\b|\bBattle\s+of\s+Salamis\b|\bBattle\s+of\s+Trafalgar\b|\bBattle\s+of\s+Lepanto\b|\bSpanish\s+Armada\b|\bpearl\s+diver\b|\bpearl\s+diving\b|\bdragon\s+boat\b|\blascar\s+sailor\b/i;

function waterMaritimeNoiseReject(text) {
  if (!text) return true;
  if (_waterMaritimeStrongRe.test(text)) return false;
  // Accept "river scene", "lake painting" type phrases
  if (/\b(?:river|lake|sea|ocean|coast|shore|beach|bay|harbour|harbor|port|canal|stream|brook|torrent|cascade|flood|deluge)\b/i.test(text)) {
    if (/\b(?:painting|scene|view|landscape|engraving|print|drawing|etching|watercolour|watercolor|illustration|mosaic|fresco)\b/i.test(text)) return false;
  }
  return true;
}

// ── Love & Courtship noise guard ──────────────────────────────────────────────
// Risk: "love" in book titles, metaphors, names; "heart" as anatomy; "kiss" in
// non-romantic contexts; "beauty" in decorative arts. Require specific iconographic
// or thematic signal.
var _loveStrongRe = /\bVenus\b|\bCupid\b|\bEros\b|\bPsyche\b|\bAphrodite\b|\bAmor\b|\bcourtship\b|\bcourtly\s+love\b|\btroubadour\b|\bminnesinger\b|\bfêtes?\s+galantes\b|\bfetes\s+galantes\b|\bWatteau\b|\bFragonard\b|\bBoucher\b|\bArnolfini\b|\bBotticelli\s+Venus\b|\bLayla\s+Majnun\b|\bRadha\s+Krishna\b|\bTristan\s+(?:Isolde|Isolt)\b|\bLancelot\s+Guinevere\b|\bPetrarch\s+Laura\b|\bRoman\s+de\s+la\s+Rose\b|\bEndymion\b|\bSelene\b|\bHero\s+Leander\b|\bPyramus\s+Thisbe\b|\bDido\s+Aeneas\b|\bParis\s+Helen\b|\bNarcissus\s+pool\b|\bEcho\s+Narcissus\b|\bamor\s+vincit\b|\bbetrothal\b|\bbetroth\b|\bbetrothed\b|\bbridal\b|\bwedding\s+(?:feast|portrait|procession|scene)\b|\blove\s+letter\s+painting\b|\bcouple\s+(?:portrait|painting|garden|scene)\b|\blovers\s+(?:painting|embrace|scene)\b|\bcourtship\s+scene\b|\bketubah\b|\bhieros\s+gamos\b|\bIshtar\b|\bInanna\b|\bHathor\s+(?:love|goddess)\b|\bGita\s+Govinda\b|\bNayika\b|\bShakuntala\b|\bKhusraw\s+Shirin\b|\bYusuf\s+Zulaikha\b|\bHafiz\s+(?:poetry|lovers|wine)\b|\bNizami\s+love\b|\bCowherd\s+Weaving\s+Girl\b|\bNiulang\s+Zhin[uü]\b|\bTanabata\s+(?:star|lovers)\b|\bTale\s+of\s+Genji\b|\bXi\s+Xiang\s+Ji\b|\bDream\s+of\s+the\s+Red\s+Chamber\b|\bRomeo\s+(?:Juliet|and)\b|\bMidsummer\s+Night.*Dream\b|\bHayez\b|\bRodin.*Kiss\b|\bKlimt.*Kiss\b|\bFreyja\b|\bFreyr\s+Gerd\b|\bSigurd\s+Brynhild\b|\bDeirdre\s+Naoise\b|\bXochiquetzal\b|\bOsun\s+(?:Yoruba|love|goddess)\b|\bSong\s+of\s+(?:Solomon|Songs)\b|\bSponsus\s+Sponsa\b|\bRuth\s+Boaz\b|\bPygmalion\s+Galatea\b|\bserenade\b.*\b(?:window|painting|print)\b|\b(?:window|painting|print)\b.*\bserenade\b/i;

function loveCourtshipNoiseReject(text) {
  if (!text) return true;
  if (_loveStrongRe.test(text)) return false;
  return true;
}

// ── Games & Sports noise guard ────────────────────────────────────────────────
// Risk: "game" as game animals or hunt quarry (overlaps Animals); "tournament"
// as a flower show or competition; "match" as a fire-lighting tool or game;
// "race" as a human ethnicity category. Require specific sport/contest signal.
var _sportStrongRe = /\bjousting\b|\btournament\s+(?:scene|combat|medieval|illuminat|manuscript|armor|crowd|jousting)\b|\bjousting\s+tournament\b|\bgladi[ao]t(?:or|orial)\b|\bchariot\s+race\b|\bcircus\s+maximus\b|\bOlympic\s+games\b|\bGreek\s+(?:athlete|wrestling|runner|gymnasium)\b|\bDiscobolu[sz]\b|\bdiscus\s+thrower\b|\bpalaestra\b|\bwrestling\s+(?:ancient|Greek|vase|Egyptian|scene|match|tomb)\b|\bBeni\s+Hasan\b|\bSenet\b|\bsumo\b|\bkushti\b|\bpehlwani\b|\bMongolian\s+wrestling\b|\bnaadam\b|\bpolo\s+(?:Persian|Mughal|Tang|Chinese|painting|miniature|scene)\b|\bTang\s+dynasty\s+polo\b|\bjeu\s+de\s+paume\b|\breal\s+tennis\b|\bcricket\s+match\b|\bbattledore\b|\bshuttlecock\b|\bhorse\s+rac(?:e|ing)\b|\bEpsom\s+Derby\b|\bNewmarket\s+race\b|\bcockfight(?:ing)?\b|\bHogarth\s+cockpit\b|\bbull-baiting\b|\bbear-baiting\b|\bice\s+skat(?:e|ing|ers)\b|\bcurling\s+game\b|\barchery\s+contest\b|\byabusame\b|\bBruegel\s+(?:children|games)\b|\bchildren\s+(?:games|playing)\s+(?:painting|Bruegel)\b|\bcard\s+players\s+Caravaggio\b|\bcard\s+sharper\b|\bcheating\s+cards\b|\bGeorges\s+de\s+la\s+Tour\s+cards\b|\bgambling\s+(?:den|scene|table)\b|\bchess\s+(?:game|player|scene|medieval|painting)\b|\bShatranj\b|\bpachisi\b|\bgo\s+game\b|\bacrobat\s+(?:performer|tumbler)\b|\btightrope\s+walker\b|\bsaltimbanque\b|\bfox\s+hunt(?:ing)?\b|\bboar\s+hunt\b|\bstag\s+hunt\b|\bball\s+game\s+(?:ancient|Mesoamerican|Aztec|Maya)\b|\btlachtli\b|\bcuju\b|\bkemari\b|\blacrosse\b|\bcalcio\s+Fiorentino\b|\bHighland\s+Games\b|\bcaber\s+toss(?:ing)?\b|\bfechtbuch\b|\bregatta\b|\bprize\s+fight\b|\bbare\s+knuckle\b|\bdragon\s+boat\b|\bPunch\s+(?:and\s+)?Judy\b|\bHenry\s+Alken\b|\bJames\s+Pollard\b|\bG[eé]ricault\s+horse\b|\bRowlandson\s+(?:boxing|sport)\b|\bWest\s+African\s+wrestling\b/i;

function gamesSportsNoiseReject(text) {
  if (!text) return true;
  if (_sportStrongRe.test(text)) return false;
  // Accept "sporting scene", "sport painting", "athletic" with art context
  if (/\b(?:sport|athletic|contest|competition|game\s+(?:scene|painting)|gaming\s+table|pastime)\b/i.test(text)) {
    if (/\b(?:painting|scene|print|engraving|drawing|mosaic|fresco|vase|manuscript|miniature|illustration)\b/i.test(text)) return false;
  }
  return true;
}

// ── Musical Instruments noise guard ──────────────────────────────────────────
// Ensures results genuinely depict or relate to musical instruments rather than
// incidental word matches (e.g. "organ" as body organ, "drum" as architectural
// column drum, "bell" as a person's surname or church bell tower).
var _musicalInstrumentPositiveRe = new RegExp(
  '\\bmusical\\s+instrument' +
  '|\\blute\\b|\\blutenist\\b|\\barchlute\\b|\\btheorbo\\b|\\bchitarrone\\b' +
  '|\\boud\\b|\\bal-oud\\b|\\bbarbat\\b' +
  '|\\bkoto\\b|\\bbiwa\\b|\\bguqin\\b|\\bgayageum\\b|\\bkomungo\\b|\\bpipa\\b' +
  '|\\bsitar\\b|\\bsarod\\b|\\bveena\\b|\\bvina\\b|\\btanpura\\b|\\bsarangi\\b' +
  '|\\brebab\\b|\\brabab\\b|\\brebec\\b|\\berhu\\b|\\bmorin\\s+khuur\\b' +
  '|\\bhurdy.gurdy\\b|\\borganistrum\\b|\\bvielle\\s+.\\s+roue\\b' +
  '|\\bkithara\\b|\\bchelys\\b|\\bbarbiton\\b|\\bpsaltery\\b' +
  '|\\bgayageum\\b|\\bdantranh\\b|\\bqanun\\b|\\bkanun\\b' +
  '|\\bsaz\\b|\\bbaglama\\b|\\bbalalaika\\b|\\bdomra\\b' +
  '|\\bvihuela\\b|\\bcittern\\b|\\borpharion\\b|\\bbandora\\b' +
  '|\\bkora\\b|\\bngoni\\b' +
  '|\\bgamelan\\b|\\bangklung\\b|\\branat\\b' +
  '|\\btabla\\b|\\bmridangam\\b|\\bpakhawaj\\b|\\bdhol\\b' +
  '|\\bdjembe\\b|\\batumpan\\b|\\bdundun\\b|\\bbat[aá]\\s+drum\\b|\\btalking\\s+drum\\b' +
  '|\\bsistrum\\b|\\bmbira\\b|\\bkalimba\\b|\\bbalafon\\b' +
  '|\\bshakuhachi\\b|\\bnoh\\s+flute\\b|\\bdizi\\b|\\bbansuri\\b' +
  '|\\bshehnai\\b|\\bduduk\\b|\\bzurna\\b|\\blaune\\b|\\blauneddas\\b' +
  '|\\bshawm\\b|\\bcrumhorn\\b|\\bchalumeau\\b|\\bbaggpipe\\b|\\bbagpipe\\b' +
  '|\\bcornetto\\b|\\bcornett\\b|\\bsackbut\\b|\\bserpent\\s+instrument\\b' +
  '|\\bophicleide\\b|\\bcarnyx\\b|\\blituus\\b|\\boliphant\\b|\\bshofar\\b' +
  '|\\baulos\\b|\\btibia\\s+(?:roman|flute|instrument)\\b' +
  '|\\bportative\\s+organ\\b|\\bpipe\\s+organ\\b|\\bpositive\\s+organ\\b' +
  '|\\bharpsichord\\b|\\bvirginals\\b|\\bspinet\\b|\\bclavichord\\b|\\bfortepiano\\b' +
  '|\\bviola\\s+da\\s+gamba\\b|\\bviol\\s+(?:player|consort|instrument)\\b' +
  '|\\blira\\s+da\\s+braccio\\b|\\bkamancheh\\b|\\bkemanche\\b' +
  '|\\bur\\s+lyre\\b|\\bbull.headed\\s+lyre\\b' +
  '|\\bmusician\\s+playing\\b|\\blute\\s+player\\b|\\bharp\\s+player\\b' +
  '|\\blyre\\s+player\\b|\\bkithara\\s+player\\b|\\boud\\s+player\\b' +
  '|\\btabla\\s+player\\b|\\bkoto\\s+player\\b|\\bgamelan\\s+player\\b' +
  '|\\bOrpheus\\s+(?:lyre|charming|playing)\\b' +
  '|\\bApollo\\s+(?:kithara|lyre|music)\\b' +
  '|\\bKing\\s+David\\s+harp\\b|\\bDavid\\s+playing\\s+harp\\b' +
  '|\\bSaint\\s+Cecilia\\s+(?:playing|organ|music)\\b' +
  '|\\bSaraswati\\s+veena\\b|\\bKrishna\\s+flute\\b' +
  '|\\bguitarist\\b|\\bguitar\\s+player\\b|\\bguitar\\s+(?:painting|still\\s+life|engraving|print|instrument)\\b' +
  '|\\bfifer\\b|\\bmusette\\b|\\btroubadour\\b|\\bminstrel\\b|\\bcourt\\s+musician\\b' +
  '|\\bchitarra\\b|\\bchitarrone\\b|\\bguitarra\\b' +
  '|\\bshamisen\\b|\\bshamishen\\b' +
  '|\\bney\\b|\\bdarbuka\\b|\\bdaf\\s+drum\\b|\\briq\\s+(?:player|tambourine)\\b' +
  '|\\baccordion\\b|\\bconcertina\\b|\\bmelodeon\\b' +
  '|\\bbarrel\\s+organ\\b|\\borgan\\s+grinder\\b|\\bstreet\\s+organ\\b' +
  '|\\bmusic\\s+box\\b|\\borchestri?on\\b|\\bplayer\\s+piano\\b' +
  '|\\bnyckelharpa\\b|\\bdidgeridoo\\b|\\bcharango\\b' +
  '|\\bharmonium\\b|\\bdholak\\b|\\bkanjira\\b' +
  '|\\byangqin\\b|\\bsheng\\b|\\bhichiriki\\b|\\bdaegeum\\b' +
  '|\\bsaung\\s+gauk\\b|\\badungu\\b|\\bshekere\\b|\\budu\\s+drum\\b' +
  '|\\bpututu\\b|\\bzampogna\\b|\\bbiniou\\b' +
  '|\\bbanjo\\s+(?:player|minstrel|painting|illustration)\\b' +
  '|\\bluthier\\b|\\bviolin\\s+maker\\b|\\bharpsichord\\s+workshop\\b' +
  '|\\ballegory\\s+of\\s+(?:hearing|music)\\b|\\bEuterpe\\b|\\bTerpsichore\\b' +
  '|\\bDavid\\s+(?:Saul|playing|harp)\\b|\\bSaul\\s+harp\\b' +
  '|\\bmusic\\s+lesson\\s+painting\\b|\\bmusic\\s+notation\\s+manuscript\\b' +
  '|\\bByzantine\\s+neumes\\b|\\bplainchant\\s+notation\\b',
  'i'
);

function musicalInstrumentsNoiseReject(text) {
  if (!text) return true;
  var t = String(text);
  var tl = t.toLowerCase();

  // "lute" as a PERSON/NAME (baseball, military, etc.) rather than the instrument.
  // Observed: "Lute Boone (baseball)" and Europeana naval officer "R. Lute".
  if (/\blute\b/i.test(tl) && !/\b(lute\s+player|playing\s+(?:a\s+)?lute|lutenist|lute\s+tablature|lute-?guitar|archlute|theorbo|chitarrone|vihuela|mandolin|oud|barbat)\b/i.test(tl)) {
    if (/\b(baseball|\(loc\)|library of congress|commandant|ltz|luitenant|hr\.?\s*ms|marine|navy|fleet|officer)\b/i.test(tl)) return true;
    // Generic person-name collisions (e.g. "R. Lute") without any music context
    if (/\b([a-z]\.\s*lute|lute,\s*[a-z]|lute\s+[a-z]{2,})\b/i.test(tl) && !/\b(music|musical|instrument|player|playing|concert|song)\b/i.test(tl)) return true;
  }

  // "organ" as "magazine/organization organ" (Polish and English usage)
  // e.g. "organ młodzieży..." == official publication, not the instrument.
  if (/\borgan\b/i.test(tl) && !/\b(pipe\s+organ|organist|organ\s+player|portative\s+organ|positive\s+organ|church\s+organ|harmonium)\b/i.test(tl)) {
    if (/\b(mlodzie|młodzie|nr\.?\s*\d+|numer\s+\d+|organ\s+m[łl]odzie|organ\s+of\s+(?:the|a)\s+\w+|journal|newspaper|bulletin)\b/i.test(tl)) return true;
  }

  // ── Wikimedia / documentary false-positive clusters ─────────────────────────
  // "Harp" frequently matches pubs/streets/venues and biology ("harp trap") instead of instruments.
  if (/\bharp\b/i.test(tl) && !/\b(harpist|harp\s+player|playing\s+harp|harp\s+playing|irish\s+harp|welsh\s+harp|frame\s+harp|bow\s+harp|harp\s+guitar|harp\s+music|harp\s+strings?)\b/i.test(tl)) {
    if (/\b(inn|hotel|pub|tavern|lane|street|road|avenue|farm|bridge\s+farm|trap|bat\s+trap|biologists?\b)\b/i.test(tl)) return true;
    if (/\bgeograph\.org\.uk\b/i.test(tl)) return true;
  }

  // "Oud" matches Dutch place names ("Oud-") and heritage inventory pages.
  if (/\boud[-\s]/i.test(tl) && !/\b(al-oud|barbat|oud\s+(player|instrument|musician)|played\s+by\s+.*\boud\b)\b/i.test(tl)) {
    if (/\b(onroerenderfgoed|rce\b|bestanddeelnr|aanzicht|voorgevel|achtergevel|overzicht|polder|watermolen|kerk)\b/i.test(tl)) return true;
    // Most "Oud-*" location strings are not the instrument.
    if (!/\b(musical|music|instrument|musician|player|playing)\b/i.test(tl)) return true;
  }

  // "Oud(h)/Oud'h" (Indian region of Oudh / Awadh) and Dutch "Oud" geography/map collisions.
  if (/\b(oud'h|oudh|awadh)\b/i.test(tl) && !/\b(oud\s+(?:player|instrument|musician)|al-oud|barbat)\b/i.test(tl)) {
    if (/\b(map|topography|statistics|districts?|cantonment|outline|survey|gazetteer|plan|plattegrond)\b/i.test(tl)) return true;
  }

  // "tibia" / "tibicinis" — botanical Latin collisions (e.g. Myrmecophila tibicinis).
  // Keep actual Roman tibia/aulos context; drop species records.
  if (/\btibicinis\b/i.test(tl) && !/\b(tibia\s+(?:roman|flute|instrument)|aulos|double\s+aulos|music|musical|instrument)\b/i.test(tl)) {
    if (/\b(myrmecophila|orchid|botanical|flora|species|genus)\b/i.test(tl)) return true;
  }

  // General “inventory photo / place” noise for this theme (Commons/heritage).
  if (/\b(geograph\.org\.uk|onroerenderfgoed|bestanddeelnr|rce\b)\b/i.test(tl) &&
      !/\b(musical|music|instrument|musician|player|playing|harpist|luthier|orchestra|concert)\b/i.test(tl)) return true;

  // Must have a genuine musical instrument signal
  if (!_musicalInstrumentPositiveRe.test(text)) {
    // Generous second check: harp, lyre, trumpet, flute as standalone terms
    // are almost always instrument-related in museum catalogues
    if (!/\b(harp|lyre|trumpet|flute|drum|organ)\b/i.test(text)) return true;
    // Reject botanical "trumpet vine / trumpet creeper / trumpet flower"
    if (/\b(trumpet|horn)\b/i.test(text) && !/\b(harp|lyre|flute|drum|organ|trumpet\s+player|playing\s+trumpet|fanfare|bugle|brass)\b/i.test(text)) {
      if (/\b(vine|creeper|plant|botanical|flower|blossom|flora|genus|species|shrub|tree)\b/i.test(text)) return true;
    }
    // But if only "organ" matched, check it's not anatomical
    if (/\b(organ)\b/i.test(text) && !/\b(lyre|harp|trumpet|flute|drum)\b/i.test(text)) {
      if (/\b(anatomic|anatomy|body|viscera|surgical|dissect|patholog|gastric|hepatic|cardiac|renal|pulmonar|intestin)\b/i.test(text)) return true;
    }
    // "drum" in architectural context (drum of a column/dome)
    if (/\b(drum)\b/i.test(text) && !/\b(lyre|harp|trumpet|flute|organ|tabla|djembe|taiko|gamelan)\b/i.test(text)) {
      if (/\b(column|capital|dome|architrave|entablature|rotunda|corinthian|ionic|doric)\b/i.test(text)) return true;
    }
  }
  return false;
}

// ── Bauhaus noise guard ───────────────────────────────────────────────────────
// Rejects false positives caused by:
//  - "walter" from "walter gropius design" matching "Walter Dowson" (Wellcome)
//  - Cold-start bypass accepting unrelated V&A items (Infant Christ, Byzantine fragment, etc.)
//  - V&A Science trade catalogs that mention modernist context loosely
var _bauhausPositiveRe = new RegExp(
  // "bauhaus" as prefix match catches compounds like "Bauhauswerkstätten", "Bauhausbücher"
  '\\bbauhaus' +
  '|\\bgropius\\b' +
  '|\\bmoholy(?:-|\\s)nagy\\b|\\bmoholy\\b' +
  // Schlemmer — last name unique enough
  '|\\bschlemmer\\b' +
  // Bayer — match in either "Herbert Bayer" or "Bayer, Herbert" order
  '|\\bherbert\\s+bayer\\b|\\bbayer[,\\s]+herbert\\b' +
  '|\\bgunta\\s+st[öo][lt]zl\\b|\\bst[öo][lt]zl\\b' +
  '|\\bjoost\\s+schmidt\\b' +
  '|\\blyonel\\s+feininger\\b|\\bfeininger\\b' +
  '|\\bjohannes\\s+itten\\b|\\bitten\\b' +
  '|\\bmarcel\\s+breuer\\b|\\bbreuer[,\\s]+marcel\\b' +
  // Albers — match in either "Josef Albers" or "Albers, Josef" / "Albers Josef" order
  '|\\bjose[f]?\\s+albers\\b|\\banni\\s+albers\\b' +
  '|\\balbers[,\\s]+(?:josef|anni)\\b' +
  '|\\bwassily\\s+(?:chair|tuoli|sessel)\\b' +
  '|\\bkandinsky\\b' +
  '|\\bwalter\\s+gropius\\b' +
  '|\\bmies\\s+van\\s+der\\s+rohe\\b' +
  '|\\bnew\\s+bauhaus\\b' +
  '|\\bvkhutemas\\b' +
  '|\\bdessau\\b' +
  '|\\bweimar\\s+(?:school|republic|period|bauhaus)\\b' +
  // De Stijl figures closely associated with Bauhaus
  '|\\bmondrian\\b|\\btheo\\s+van\\s+doesburg\\b|\\bdoesburg\\b' +
  '|\\bmarianne\\s+brandt\\b' +
  '|\\bwilhelm\\s+wagenfeld\\b' +
  '|\\bxanti\\s+schawinsky\\b' +
  '|\\bmax\\s+bill\\b',
  'i'
);

function bauhausNoiseReject(text) {
  if (!text) return true;
  // Must contain at least one genuine Bauhaus cultural signal
  if (!_bauhausPositiveRe.test(text)) return true;
  // Reject obvious non-Bauhaus content even if a Bauhaus name appears incidentally
  // (e.g. Wellcome labs named after "Walter Dowson" rather than Walter Gropius)
  if (/\bphysiological\s+research\b|\bwellcome\s+(?:laborator|research)\b/i.test(text)) return true;
  // Reject pre-20th century paintings/objects with no genuine Bauhaus connection
  // (Italian Baroque, Byzantine, Dutch Golden Age, etc.)
  if (/\b(baroque|byzantine|romanesque|gothic|renaissance)\b/i.test(text) &&
      !_bauhausPositiveRe.test(text)) return true;
  // Reject purely industrial trade catalogs unrelated to Bauhaus design theory
  if (/\b(?:copper\s+tubing|gas\s+(?:company|light|coke)|neon\s+sign|hosiery|trade\s+catalogue|trade\s+literature)\b/i.test(text) &&
      !/\bbauhaus\b/i.test(text)) return true;
  return false;
}

// ── Korean Art & Buddhism noise guard ────────────────────────────────────────
var _koreanPositiveRe = new RegExp(
  '\\b(korean|goryeo|joseon|silla|baekje|goguryeo|buncheong|celadon.*korea|korean celadon' +
  '|minhwa|dancheong|haeinsa|tripitaka|bulguksa|moon.jar|white.porcelain.*korea' +
  '|korean.lacquer|bojagi|pojagi|chaekgeori|kwanhakdo|dansaekhwa|sipjangsaeng' +
  '|magpie.*tiger|tiger.*korean|pansori|hanji|seokguram|donguibogam' +
  '|goryeo.*paint|joseon.*paint|korean.*paint|korean.*print|korean.*buddhist' +
  '|buddhist.*korea|korean.shamani|minjung|kimchi|hanbok|hangeul|hangul' +
  '|wonhyo|hyewon|danwon|joseon.dynasty|goryeo.dynasty|korea)\\b',
  'i'
);

function koreanArtNoiseReject(text) {
  if (!text) return true;
  var t = String(text || '').toLowerCase();
  // Enforce strict positive requirement: at least one genuine Korean cultural signal
  if (!_koreanPositiveRe.test(t)) return true;

  // Drop documentary photo archive rows (esp. LOC via Flickr Commons) that match only on place/people.
  // These swamp the theme with "Pyeng Yang" / street / class / prince photos.
  if ((/\b\(loc\)\b|\blibrary of congress\b/i.test(t) || (/\bflickr\b/i.test(t) && /\bcommons\b/i.test(t))) &&
      /\b(pyeng\s*yang|pyong\s*yang|main\s+street|east\s+gate|village\s+well|girls'?\\s+class|elder\\b|prince\\b|orator\\b|camp\\b|mines?\\b)\b/i.test(t) &&
      !/\b(painting|print|scroll|screen|calligraphy|buddha|bodhisattva|buddhist|temple|pagoda|mural|celadon|buncheong|porcelain|minhwa|dancheong|sutra|tripitaka)\b/i.test(t)) {
    return true;
  }

  // Hard-drop botanical/herbarium clusters that match on "korean" species epithets (koreana/korean fir)
  // or national demonyms but are not art/Buddhist culture.
  if (/\b(herbarium|botanical|rbge|royal botanic|abies|buxus|microphylla|wilson|e\.h\.wilson|nakai|var\.)\b/i.test(t) &&
      /\b(koreana|korean\s+fir|abies\s+koreana|buxus\s+microphylla)\b/i.test(t) &&
      !/\b(thangka|buddha|bodhisattva|buddhist|mandala|sutra|tripitaka|pagoda|temple|mural|painting|scroll|screen|celadon|buncheong|porcelain|minhwa|dancheong)\b/i.test(t)) {
    return true;
  }

  // Additional botany collisions: Pinus koraiensis / arboretum photos.
  if (/\b(pinus\s+koraiensis|koraiensis|arboretum|koreansembra)\b/i.test(t) &&
      !/\b(painting|print|scroll|screen|calligraphy|buddha|bodhisattva|buddhist|temple|pagoda|mural|celadon|buncheong|porcelain|minhwa|dancheong|sutra|tripitaka)\b/i.test(t)) {
    return true;
  }

  // Hard-drop modern medals/propaganda gifts that match on "Korea"/Pyongyang.
  if (/\b(ordensmedalje|medal|uniformsstribe|pyangyang|ceaușescu|ceausescu)\b/i.test(t) &&
      !/\b(buddha|buddhist|bodhisattva|sutra|temple|thangka|mandala|celadon|buncheong|minhwa|dancheong)\b/i.test(t)) {
    return true;
  }

  // Hard-drop generic documentary scenes "in Korea" (shops, market stalls, railway, telegraph poles, woodyard)
  // unless the row has a clear art/ritual object signal.
  if (/\b(in\s+korea|beside a dusty street|market stalls|sedan chairs|railway track|telegraph poles|woodyard|sawing a baulk of timber)\b/i.test(t) &&
      !/\b(painting|print|scroll|screen|calligraphy|buddha|bodhisattva|buddhist|temple|pagoda|mural|celadon|buncheong|porcelain|minhwa|dancheong)\b/i.test(t)) {
    return true;
  }

  // Drop travel/tourism ephemera: streets/hotels/wedding processions/customs photo-sets (esp. V&A Science).
  if (/\b(customs of korea|bright customs of korea|chosen hotel|ancient korean pavilion|procession of a wedding|korean women weep|washerwoman|girl with korean doll|street in heij[oō]|korean horseback acrobats)\b/i.test(t) &&
      !/\b(painting|print|woodblock|lithograph|etching|engraving|screen|scroll|calligraphy|minhwa|dancheong|celadon|buncheong|porcelain)\b/i.test(t)) {
    return true;
  }

  // Drop maps/atlases/grammar/linguistics that are "in Korean" but not art objects.
  if (/\b(map\b|atlas\b|terminations of the verb|grammar|dictionary|lexicon)\b/i.test(t) &&
      !/\b(painting|print|woodblock|lithograph|etching|engraving|screen|scroll|calligraphy|minhwa|dancheong)\b/i.test(t)) {
    return true;
  }

  // Drop food/novelty objects that collide on "korean" but aren't art/buddhism.
  if (/\b(korean\s+carrot|kimchi)\b/i.test(t) &&
      !/\b(painting|print|screen|scroll|calligraphy|minhwa|dancheong|celadon|buncheong|porcelain)\b/i.test(t)) {
    return true;
  }

  // Reject obvious non-Korean content even if a Korean term somehow appears
  if (/\b(european|flemish|italian|french|german|dutch|spanish|british|american)\b/i.test(t) &&
      !_koreanPositiveRe.test(t)) return true;
  return false;
}

// ── Mughal & Indian Miniature noise guard ─────────────────────────────────────
var _mughalPositiveRe = new RegExp(
  '\\b(mughal|akbar|jahangir|shah.jahan|aurangzeb|babur|humayun|rajput|deccani|pahari' +
  '|akbarnama|padshahnama|baburnama|hamzanama|tutinama|ragamala' +
  '|krishna.*radha|radha.*krishna|gita.govinda|bhagavata.purana' +
  '|ramayana.*miniature|mahabharata.*miniature|mughal.*court|mughal.*painting' +
  '|mughal.*manuscript|mughal.*album|rajput.*painting|deccani.*painting' +
  '|pahari.*painting|kishangarh|basohli|kangra|bundi|mewar|bikaner' +
  '|jaipur.*miniature|indian.*miniature|persian.*miniature|safavid.*miniature' +
  '|fatehpur.sikri|taj.mahal|red.fort.*mughal|zenana|india.*manuscript' +
  '|mughal.*jewel|mughal.*textile|mughal.*carpet|subcontinent.*art' +
  '|indian.court.paint|miniature.india|miniature.*india|india.*miniature)\\b',
  'i'
);

function mughalArtNoiseReject(text) {
  if (!text) return true;
  // Enforce strict positive requirement: at least one genuine Mughal/Indian miniature signal
  if (!_mughalPositiveRe.test(text)) return true;
  // Reject European decorative drawings, carriages, furniture designs, etc.
  if (/\b(brewster|giulio.romano|le.barbier|percier|preissler|stanton|forrester|ware)\b/i.test(text)) return true;
  if (/\b(omnibus|landaulet|landau|clarence|wagonette|carriage.*design|design.*carriage)\b/i.test(text)) return true;
  if (/\b(alsatian|european|flemish|french.*design|german.*design|italian.*design|british.*design)\b/i.test(text) &&
      !_mughalPositiveRe.test(text)) return true;
  return false;
}

// ── Central Asian & Gandharan noise guard ────────────────────────────────────
var _centralAsianPositiveRe = new RegExp(
  '\\b(gandharan|gandhara|sogdian|bactrian|kushan|samarkand|bukhara|timurid' +
  '|dunhuang|silk.road|kizil|bezeklik|kumtura|penjikent|pendjikent|transoxiana' +
  '|fergana|khotan|afrasiab|parthian|seleucid|greco.bactrian|kushano.sasanian' +
  '|mogao|manichaean|uzbekistan|tajikistan|kyrgyzstan|kazakhstan|turkmenistan' +
  '|khwarezm|afghanistan.*art|central.asian|bactria|oxus.treasure|tillya.tepe' +
  '|ai.khanoum|merv|chorasmian|surkh.kotal|hadda|kushan.*buddha|gandhara.*buddha' +
  '|gandhara.*sculpture|indo.greek|greco.roman.*india|silk.road.art' +
  '|central.asian.bronze|nomadic.central|steppe.central)\\b',
  'i'
);

function centralAsianNoiseReject(text) {
  if (!text) return true;
  // Enforce strict positive requirement
  if (!_centralAsianPositiveRe.test(text)) return true;
  return false;
}

// ── Eurasian Steppe Cultures: hard-negative junk (Commons concerts, taxonomy, catalog noise) ──
// Returns true to REJECT. Prefer negatives over strict positive-only so thin Commons titles for
// legitimate Scythian/Golden Horde objects are not dropped.
function eurasianSteppeNoiseReject(text) {
  if (!text) return false;
  var t = String(text);
  var low = t.toLowerCase();

  // Music / festival / band promos (not Attila the Hun art)
  if (/\b(impericon|impericon festival|metal band|\(band\)|rock band|concert photo|festival attila|oberhausen)\b/i.test(t)) return true;
  if (/\bgolden horde \(band\)|\(band\).*golden horde\b/i.test(low)) return true;

  // Taxonomy / nature plates (American robin, oaks, insect species named attila)
  if (/\b(turdus migratorius|american robin)\b/i.test(t)) return true;
  if (/\bquercus\b.*\b(vrinus|migratorius)\b/i.test(low)) return true;
  if (/\battila rufus\b/i.test(low)) return true;
  if (/\b(lepidoptera|noctuidae|geometridae)\b.*\battila\b/i.test(low)) return true;

  // Library catalog metadata (Polona / foreign catalog titles)
  if (/\bcentralny katalog\b/i.test(t)) return true;

  // Generic geograph UK / unrelated European barrows when title is clearly British locality
  if (/\bgeograph\.org\.uk\b/i.test(low) && /\b(cornwall|devon|somerset|wales|england)\b/i.test(low) &&
      !/\b(scyth|saka|kurgan|steppe|mongol|nomad|siberia)\b/i.test(low)) return true;

  return false;
}

// ── Japanese Woodblock & Art noise guard ─────────────────────────────────────
var _japaneseArtPositiveRe = new RegExp(
  '\\b(ukiyo-e|ukiyo|woodblock|hokusai|hiroshige|kuniyoshi|yoshitoshi|utamaro' +
  '|surimono|nishiki-e|bijin|shunga|ehon|yokai|kabuki|utagawa|kitagawa' +
  '|katsushika|rinpa|yamato-e|emaki|genji|murasaki|heian.*japan|kamakura.*japan' +
  '|muromachi.*japan|edo.*japan|edo.*period|meiji.*japan|meiji.*period' +
  '|samurai.*paint|ukiyoe|japanese.*woodblock|japanese.*print|japanese.*ink' +
  '|japanese.*screen|japanese.*lacquer|japanese.*scroll|japanese.*netsuke' +
  '|japanese.*calligraphy|japan.*museum|japanese.art|kano.school' +
  '|tosa.school|kano.*paint|rinpa.*paint|yamato.*paint|japan.*paint' +
  '|japan.*draw|japan.*wood|japan.*cut|japan.*illust)\\b',
  'i'
);

function japaneseArtNoiseReject(text) {
  if (!text) return true;
  // Enforce strict positive requirement: at least one genuine Japanese art signal
  if (!_japaneseArtPositiveRe.test(text)) return true;
  // Reject Pacific Island / Oceanic artefacts that slip in via material words like "wood"
  if (/\b(maori|polynesian|melanesian|micronesian|oceanic|pacific.island|tahitian|tongan|samoan|fijian|hawaiian.*feather|hawaiian.*cloak|tapa.cloth|barkcloth.*pacific)\b/i.test(text)) return true;
  // Reject ancient Egyptian / Near Eastern items that match on unrelated signal
  if (/\b(egyptian|mesopotamian|assyrian|sumerian|akkadian|limestone.*egypt|egypt.*limestone|solar.hymn.*egypt|egypt.*hymn)\b/i.test(text) &&
      !_japaneseArtPositiveRe.test(text)) return true;
  return false;
}

// ── Shinto & Japanese Sacred noise guard ─────────────────────────────────────
var _shintoPositiveRe = new RegExp(
  '\\b(shinto|kami|torii|amaterasu|susanoo|izanagi|izanami|kojiki|nihon.shoki' +
  '|miko|kagura|mikoshi|matsuri.*japan|japanese.*shrine|shrine.*japan' +
  '|inari.*fox|fox.*inari|tengu.*japan|oni.*japan|japanese.*deity|japanese.*sacred' +
  '|japan.*sacred|ema.*votive|shimenawa|omamori|ofuda|harae|misogi|norito' +
  '|honden|haiden|torii.gate|ise.jingu|izumo|fushimi.inari|shinto.*ritual' +
  '|shinto.*shrine|shinto.*sculpture|shinto.*paint|yamabushi|honji.suijaku' +
  '|raigo|mandala.*japan|japan.*mandala|japanese.sacred|japan.*sacred' +
  '|japanese.*festival.*shrine|shrine.*festival.*japan)\\b',
  'i'
);

function shintoNoiseReject(text) {
  if (!text) return true;
  // Enforce strict positive requirement: at least one genuine Shinto/Japanese sacred signal
  if (!_shintoPositiveRe.test(text)) return true;
  // Reject unrelated deities / goddess figures from other traditions
  if (/\b(diana|minerva|venus|athena|artemis|luna.*roman|roman.*luna|greek.*goddess|roman.*goddess|mesopotamian|assyrian|winged.*deity|deity.*winged)\b/i.test(text) &&
      !_shintoPositiveRe.test(text)) return true;
  return false;
}

// ── Bestiaries & Herbals noise guard ──────────────────────────────────────────
function bestiariesHerbalsNoiseReject(text) {
  var t = String(text || '').toLowerCase();
  if (!t) return false;

  // Hard-drop obvious book-cover / library-metadata items.
  if (/\b(open library|covers\.openlibrary\.org|volume\b|vol\.\b|in ten volumes|title page|front cover|cover and pages)\b/i.test(t)) return true;

  // Drop generic bible/sermon/theology catalog records unless they explicitly indicate bestiary/herbal content.
  var bestiarySignal = /\b(bestiary|bestiarium|physiologus|herbal|hortus sanitatis|materia medica|animalium|de animalibus|de animalium|batrachomyomachia|dracaena draco|herbarium)\b/i;
  if (/\b(bible|psalter|psalms|sermons?|vitae sanctorum|lives of saints|historia ecclesiastica|commentary on the psalms|commentary on the song of songs|theological miscellany)\b/i.test(t) &&
      !bestiarySignal.test(t)) return true;

  // Drop missionary / devotional documentary photos that leak via "animal" / "herbal" token hits.
  if (/\b(missionary|devotional literature|statuette of the virgin mary|chapel|cathedral|church)\b/i.test(t) &&
      !bestiarySignal.test(t)) return true;

  // Drop modern/general history compilations misfiled as "herbal/bestiary".
  if (/\b(american scenes|principally moral and religious|history of the british dog|natural history of pigeons)\b/i.test(t) &&
      !bestiarySignal.test(t)) return true;

  return false;
}

// ── Monsters noise guard ──────────────────────────────────────────────────────
function monstersNoiseReject(text) {
  var t = String(text || '').toLowerCase();
  if (!t) return false;

  // Strong monster / mythical creature signals → keep.
  var monsterSignal = /\b(monster|sea[- ]monster|sea[- ]monsters|chimera|griffin|gryphon|hydra|cerberus|medusa|gorgon|dragon|basilisk|harpy|sphinx|unicorn|triton|nereid|centaur|satyr|pegasus|andromeda|actaeon)\b/i;
  if (monsterSignal.test(t)) return false;

  // Wellcome “curiosities” / human anomaly prints are not the Monsters theme intent.
  if (/\b(siamese twins?|chang and eng|general tom thumb|dwarf\b|giant\b|albino|conjoint twins?|medical curiosit|freak show)\b/i.test(t)) return true;

  // Drop generic mythology/classical gods if no monster signal (common leakage).
  if (/\b(apollo|ceres|minerva|diana|athena|bacchus|hercules)\b/i.test(t) && !monsterSignal.test(t)) return true;

  return false;
}

// ── Chinese Sacred & Taoist noise guard ───────────────────────────────────────
// Goal: prevent "Chinese" documentary photo archives, Western church designs, and generic decorative objects
// from leaking into the Chinese Sacred & Taoist theme. Require explicit Taoist/Daoist or Chinese sacred signals.
var _chineseSacredPositiveRe = new RegExp(
  '\\b(' + [
    // Taoism / Daoism
    'taoist','daoist','daoism','taoism','daodejing','dao de jing','tao te ching','laozi','lao\\s*tzu','lao\\s*zi','zhuangzi','zhuang\\s*tzu',
    'bagua','ba\\s*gua','taiji','tai\\s*ji','yin\\s*-?\\s*yang','yin\\s*yang',
    'neidan','waidan','immortal\\b','immortals\\b','eight\\s+immortals',
    'lu\\s*dongbin','zhongli\\s+quan','li\\s*tieguai','han\\s*xiangzi','he\\s*xiangu','lan\\s*caihe','cao\\s*guojiu','zhang\\s*guolao',
    'zhenwu','xuanwu','jade\\s+emperor','yuhuang','yuhuang\\s+shangdi','celestial\\s+master','zhengyi','lingbao','quanzhen',
    'daoist\\s+temple','taoist\\s+temple','daoist\\s+priest','taoist\\s+priest','ritual\\s+robe','jiangyi',
    'talisman','fu\\b','f[uú]\\b','ling\\s*fu','talismanic',
    // Chinese sacred (Buddhist overlap accepted in this theme)
    'guanyin','avalokiteshvara','bodhisattva','luohan','arhat','sutra','buddha\\b','buddhist\\b',
    // Vernacular sacred prints
    'nianhua','door\\s+gods','menshen','new\\s+year\\s+print'
  ].join('|') + ')\\b',
  'i'
);

function chineseSacredTaoistNoiseReject(text) {
  if (!text) return true;
  var t = String(text || '').toLowerCase();

  // Strict positive requirement
  if (!_chineseSacredPositiveRe.test(t)) return true;

  // Hard-drop recurring unrelated clusters even if a token sneaks in.
  if (/\b(order of the holy ghost|projected church|church for the order|ranelagh gardens|rotundo|brazil gardens, hull|three blind mice|paula rego)\b/i.test(t)) return true;
  if (/\b(norigae|korean|samjak|danjak)\b/i.test(t)) return true;
  // Documentary LOC / parade / army photo dumps
  if (/\b\(loc\)\b|\blibrary of congress\b/i.test(t) && /\b(sailors?|army|manoeuvres|maneuvers|rr\b|railroad|parade|wreath|grant's tomb)\b/i.test(t)) return true;
  // Generic museum-building / tourism shots
  if (/\bbritish museum\b/i.test(t) && !/\b(daoist|taoist|immortal|guanyin|bodhisattva|nianhua|door gods|menshen)\b/i.test(t)) return true;
  // Wrong-culture demon/angel clusters matched via "demon"
  if (/\b(d[üu]rer|albrecht d[üu]rer|arjuna|karna|wouwerman)\b/i.test(t)) return true;

  return false;
}

// ── North American Folk Magic noise guard ────────────────────────────────────
// Goal: stop "folk" collisions (quilts/barns/plantations) and book-scan dumps (Salem history)
// while keeping hoodoo/conjure/rootwork, Pow-wow/Braucherei hex signs, charms, bottles, talismans.
var _naFolkMagicPositiveRe = new RegExp(
  '\\b(' + [
    // Hoodoo / conjure / rootwork
    'hoodoo','rootwork','root\\s*work','conjure','conjuration','root\\s*doctor','mojo\\s*bag','gris[-\\s]?gris','juju\\b','lucky\\s*hand',
    // Pow-wow / Pennsylvania Dutch / Braucherei
    'pow[-\\s]?wow\\b','powwow\\b','braucherei','brauchery','powwowing','hex\\s*sign','hex\\s*paint','hexerei',
    // Folk magic objects & practices
    'charm\\s*bag','conjure\\s*bag','amulet','talisman','spell\\b','witch\\s*bottle','bottle\\s*spell','conjure\\s*bottle',
    'protective\\s*charm','ward\\b','apotropaic','mojo\\b',
    // Gullah / Geechee
    'gullah','geechee',
    // Specific traditions/terms
    'granny\\s*witch','appalachian\\s+folk\\s+magic','ozark\\s+folk\\s+magic'
  ].join('|') + ')\\b',
  'i'
);

function northAmericanFolkMagicNoiseReject(text) {
  if (!text) return true;
  var t = String(text || '').toLowerCase();
  if (!_naFolkMagicPositiveRe.test(t)) return true;

  // Hard reject obvious "folk" collisions unless the row has strong magic signals.
  if (/\b(quilt|quilt\\s*trail|barn\\s*tour|plantation|main\\s*house|kitchen,\\s*mcleod|dairy\\s*cabin)\\b/i.test(t) &&
      !/\b(hex\\s*sign|pow[-\\s]?wow|hoodoo|conjure|rootwork|mojo|braucherei)\\b/i.test(t)) return true;

  // Reject generic Salem-history book scans in this theme (keep those in `witchcraft`/`grimoires` instead).
  if (/\bsalem\\s+witch|witchcraft\\s+trials?\\b|wonders\\s+of\\s+the\\s+invisible\\s+world\\b|cotton\\s+mather\\b/i.test(t) &&
      !/\b(hoodoo|conjure|rootwork|pow[-\\s]?wow|hex\\s*sign|braucherei)\\b/i.test(t)) return true;

  // Reject generic documentary Christianity/revival photos mistakenly tagged as "folk".
  if (/\b(baptism|revival\\b|church\\b|sermon\\b)\\b/i.test(t) &&
      !/\b(conjure|hoodoo|rootwork|gris[-\\s]?gris|mojo|pow[-\\s]?wow|hex\\s*sign)\\b/i.test(t)) return true;

  return false;
}

// ── Himalayan & Tibetan Buddhist noise guard ──────────────────────────────────
// Goal: require clear Tibetan/Vajrayana signals and prevent generic Wellcome etchings/anatomy/history
// from leaking in when terms like "mandala" or "deity" collide.
var _himalayanPositiveRe = new RegExp(
  '\\b(' + [
    // Region / language
    'tibet','tibetan','lhasa','himalaya','himalayan','nepalese\\b','bhutanese\\b',
    // Vajrayana / Tibetan Buddhism
    'vajrayana','tantric\\s+buddh','lama\\b','lamaism','dalai\\s+lama','panchen\\s+lama',
    'thangka','thankas','mandala','kalachakra','bhavachakra','wheel\\s+of\\s+life',
    'mahasiddha','siddha\\b','mahamudra','dzogchen','bardo','tulku\\b',
    'rgyan\\s+tshogs','gter\\s+ma','terma\\b',
    // Deities / protectors commonly in Tibetan iconography
    'avalokiteshvara','chenrezig','vajrapani','manjushri','mahakala','palden\\s+lhamo',
    'yamantaka','yama\\b','dharmaraja','vajrabhairava','bhairava',
    'aksobhya','amitabha','vairocana','usnisavijaya','lokapala',
    // Ritual / material culture
    'ritual\\s+dance','cham\\b','mask\\b.*\\b(cham|lamaist|tibetan)',
    'amulet','talisman','protective\\s+amulet','fortune\\s+telling\\s+card',
    'tibetan\\s+medicine','moxa\\b','bloodletting\\b.*\\btibet'
  ].join('|') + ')\\b',
  'i'
);

function himalayanNoiseReject(text) {
  if (!text) return true;
  var t = String(text || '').toLowerCase();
  if (!_himalayanPositiveRe.test(t)) return true;

  // If it matches only generic "mandala"/"amulet" language but has strong Western/anatomy/history cues, drop.
  if (/\b(etching|engraving|lithograph|goya|callot|tower\\s+hill|saint-denis|henry\\s+iv|fossil|jaw\\s*bones|commerce\\b|champagne|gouty|boots\\b)\\b/i.test(t) &&
      !/\b(tibet|tibetan|thangka|dalai\\s+lama|vajrayana|kalachakra|bhavachakra|chenrezig|avalokiteshvara|mahakala|palden\\s+lhamo)\\b/i.test(t)) {
    return true;
  }

  return false;
}

// ── Southeast Asian Art & Iconography noise guard ─────────────────────────────
// Goal: require real Southeast Asian cultural signals (not necessarily religious) while preventing
// "Champa" (Vietnam) terms colliding with Philippe de Champaigne / Champagne (France) and other junk.
var _seAsiaArtPositiveRe = new RegExp(
  '\\b(' + [
    // Region / cultures
    'southeast\\s+asia','south[-\\s]?east\\s+asian',
    'khmer','cambodia','cambodian','angkor','angkor\\s+wat','angkor\\s+thom','bayon','banteay\\s+srei','prasat',
    'javanese','java\\b','borobudur','prambanan','majapahit','srivijaya','sailendra',
    'balinese','bali\\b','kamasan',
    'thai\\b','siam\\b','ayutthaya','sukhothai','dvaravati','lopburi','u\\s*thong',
    'burmese','myanmar','burma\\b','bagan','pagan\\s+temple','ava\\s+period','nat\\s+spirit',
    'lao\\b','laos\\b','lan\\s+xang','luang\\s+prabang',
    'vietnamese','vietnam\\b','nguyen\\s+dynasty','ly\\s+dynasty','tran\\s+dynasty',
    'malay\\b','malaysia\\b','malaysian','brunei\\b','timor\\b','east\\s+timor','tetum\\b',
    'indonesia\\b','indonesian','sumatra\\b','borneo\\b','kalimantan','sulawesi\\b','celebes\\b','flores\\b','sumbawa\\b','lombok\\b','komodo\\b',
    'philippines\\b','filipino','luzon\\b','visayas\\b','mindanao\\b',
    'singapore\\b',
    // Cham / Champa — require explicit context words to avoid Champaigne/Champagne collisions
    'cham\\b','champa\\b','my\\s+son\\s+sanctuary','po\\s+nagar','danang\\b','indrapura','vijaya\\b',
    // Iconography / objects / media
    'apsara','devata','devaraja','linga','yoni','garuda','hanuman','naga\\b','ramayana','ramakien','jataka',
    'mandala','yantra','buddha\\b','buddhist\\b','bodhisattva',
    'kammavaca','kammavācā','parabaik','samut\\s+khoi','khoi\\s+paper',
    'wayang','wayang\\s+kulit','topeng','barong','rangda','khon\\b','nang\\s+shadow',
    'kalaga\\b',
    // Techniques / material culture (high-yield catalog language)
    'batik','ikat','songket','tais\\b','lontar','keris\\b','kris\\b','pamor',
    'lacquer','lai\\s+rot\\s+nam','thayo','shwei\\s+zawa','niello','repousse',
    'gamelan','saung\\s+gauk','kulintang'
  ].join('|') + ')\\b',
  'i'
);

function southeastAsianArtNoiseReject(text) {
  if (!text) return true;
  var t = String(text || '').toLowerCase();

  // Require real Southeast Asian cultural signals.
  if (!_seAsiaArtPositiveRe.test(t)) return true;

  // Drop obvious non–Southeast Asia false positives that slip through via overly-generic "lao"/"java" query hits
  // or collection-wide "Asian" labels.
  // (Observed: Greek vases, Indian epics/miniatures, Japanese Buddhist paintings, generic "tiraz/patolu" textiles.)
  if (/\b(greek|hellenistic|roman\b|etruscan|bce\b|attic|kylix|amphora|lekythos)\b/i.test(t)) return true;
  if (/\b(japan|japanese|neh[ae]n[-\s]?zu|nehan[-\s]?zu)\b/i.test(t)) return true;
  if (/\b(harivamsa|harivaṃsa|krishna\b|balarama|kalki\s+avatar)\b/i.test(t) &&
      !/\b(thailand|thai|siam|cambodia|khmer|myanmar|burmese|vietnam|vietnamese|indonesia|indonesian|java|javanese|bali|balinese|philippines|filipino|laos|lao|malay|malaysia)\b/i.test(t)) {
    return true;
  }
  if (/\b(tiraz|patolu|sari\b|mashru)\b/i.test(t) &&
      !/\b(indonesia|indonesian|java|javanese|bali|balinese|thailand|thai|siam|cambodia|khmer|myanmar|burmese|vietnam|vietnamese|philippines|filipino|malay|malaysia|laos|lao)\b/i.test(t)) {
    return true;
  }

  // Drop generic travel/tourism/food photos (common Wikimedia/Flickr collisions) unless clearly art/object focused.
  if (/\b(sunset|beach|hyatt|hotel|food\b|tourist\b|tourism\b|marketplace\b)\b/i.test(t) &&
      !/\b(sculpture|relief|mural|painting|print|manuscript|lontar|mask|puppet|bas\s*relief|bronze\b|stone\b|lintel|textile|banner|amulet|yantra)\b/i.test(t)) {
    return true;
  }

  // Drop modern politics / military / infrastructure documentary rows (common Wikimedia collisions for Vietnam).
  if (/\b(peace\s+agreement|agreement\s+signing|naval\s+shipyard|usn\s+\d+|provisional\s+government|embassy\s+of\s+vietnam|international\s+aid\s+monument|saigon\b|ho\s+chi\s+minh\s+city|quảng\s+nam|quang\s+nam)\b/i.test(t) &&
      !/\b(sculpture|relief|mural|painting|print|manuscript|textile|lacquer|woodblock|bronze|stone|temple)\b/i.test(t)) {
    return true;
  }
  // Drop maps/flags/seals unless explicitly presented as an art object (print/painting/manuscript).
  if (/\b(map\s+of\b|flag\s+of\b|seal\s+of\b)\b/i.test(t) &&
      !/\b(print|lithograph|engraving|etching|woodcut|woodblock|painting|manuscript|illum|calligraphy)\b/i.test(t)) {
    return true;
  }

  // Drop generic ethnographic "people/places" scenes unless the row clearly centers an artwork/object.
  if (/\b(javanese|java|balinese|bali|burmese|thai|siam|khmer|cambodia|vietnamese|indonesian|philippine|filipino)\b/i.test(t) &&
      /\b(woman|women|girl|girls|man\b|men\b|people|child|children|seated|standing|procession|carried|litter|plantation|street|market)\b/i.test(t) &&
      !/\b(mask|puppet|wayang|textile|batik|ikat|songket|sculpture|relief|mural|temple|lintel|bronze|ceramic|lacquer|manuscript|lontar|parabaik|samut\s+khoi|kammav)\b/i.test(t)) {
    return true;
  }

  // Drop US/Europe "motor court / court house / post office" postcard clusters that collide on the word "court".
  if (/\b(motor\s+court|auto\s+court|tourist\s+court|court\s+house|custom\s+house|post\s+office)\b/i.test(t) &&
      !/\b(thai\b|siam\b|khmer|angkor|javanese|balinese|bali\b|burmese|myanmar|vietnam|cham\b|champa\b)\b/i.test(t)) {
    return true;
  }

  // Hard-drop the Champaigne/Champagne collision cluster.
  if (/\b(champaigne|champagne\\b|champagne\\s+school|veue\\s+du\\s+chasteau|le\\s+charivari)\b/i.test(t) &&
      !/\b(cham\\b|champa\\b|my\\s+son\\s+sanctuary|po\\s+nagar|danang\\b|angkor|khmer|javanese|balinese|thai\\b|burmese|myanmar|vietnam)\b/i.test(t)) {
    return true;
  }

  // Hard-drop generic modern geopolitics/security docs.
  if (/\b(asean|security\\s*:|critical\\s+assessment)\b/i.test(t) &&
      !/\b(manuscript|illum|painting|sculpture|relief|mural|thangka|textile|mask|puppet)\b/i.test(t)) {
    return true;
  }

  return false;
}

/**
 * Arts & Crafts Movement: Renaissance "della Robbia" vs Liverpool Della Robbia Pottery;
 * Civil War photos; Flemish Ommegang paintings that share exhibition keywords.
 * @returns {boolean} true → drop row
 */
/**
 * Anatomical & Medical: block celestial/astronomy prints and manuscripts that collide with
 * search-term / anchor vocabulary ("medical illustration", "diagram", etc.).
 * @returns {boolean} true → drop row
 */
function anatomyNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (!t.trim()) return false;

  var hasStrongAnatomy = /\b(vesalius|ecorche|dissection|anatomical plate|wound man|albinus|cheselden|soemmerring|bartolommeo eustachi|falloppio|valverde)\b/i.test(text);
  if (hasStrongAnatomy) return false;

  if (/\b(astronomia|astronomer|astronomical (?:atlas|chart|print|table)|celestial (?:sphere|chart|atlas|globe|map)|planetary (?:orbit|diagram)|zodiac (?:sign|belt|constellation))\b/i.test(text)) return true;
  if (/^\s*astronomia\s*$/i.test(String(text || '').trim())) return true;

  return false;
}

/**
 * Drop obvious wrong-continent rows from library APIs (Yale/NYPL/Europeana) for any PACIFIC & OCEANIA theme.
 * MUST_MATCH alone can pass on "Pacific" in a subject line or generic "island" while the object is India/China/US.
 * @returns {boolean} true → reject row
 */
function pacificOceaniaGeographyNoiseReject(text, themeKey) {
  if (!text || !themeKey || !THEMES[themeKey] || String(THEMES[themeKey].group || '') !== 'PACIFIC & OCEANIA') {
    return false;
  }
  var tl = String(text).toLowerCase();
  // Kimberley, Western Australia (rock art / Indigenous) vs Kimberley diamond fields, South Africa — MUST_MATCH
  // on "Kimberley" alone was admitting Boer War / mine Woodburytypes (user CSV).
  if (/\bkimberley\b/i.test(tl) && /\b(south africa|south african|griqualand|boer|siege of kimberley|diamond (?:mine|field|office|market)|kimberley club|cape town|pretoria|orange free state|transvaal|johannesburg)\b/i.test(tl)
    && !/\b(western australia|northern territory|queensland|aboriginal|yolngu|wandjina|arnhem|australian)\b/i.test(tl)) {
    return true;
  }
  // Strong Pacific / Oceania / Indigenous Australia context — keep.
  var strongPacificRe = /\b(kiribati|tarawa|gilbert islands|solomon islands|vanuatu|new caledonia|fiji|tonga|samoa|wallis|futuna|hawaii|hawaiian|māori|maori|papua|new guinea|sepik|malagan|asmat|marshall|micronesia|melanesia|polynesia|palau|yap|chuuk|truk|pohnpei|ponape|guam|chamorro|northern mariana|caroline islands|tuvalu|niue|tokelau|nauru|rapa nui|easter island|tahiti|marquesas|cook islands|american samoa|west papua|png\b|torres strait|arnhem|yolngu|tiwi|wandjina|kimberley|larrakitj|lapita|outrigger|waka\b|tapa cloth|kava|te papa|aotearoa|new zealand|federated states of micronesia|micronesian|melanesian|polynesian|pacific island|pacific isles|oceanic art|western desert painting|central desert art|australian aboriginal|indigenous australian|missionary station,?\s*kiribati|christian children at tarawa|indigenous (men|women|people).*solomon)\b/i;
  if (strongPacificRe.test(tl)) {
    return false;
  }
  // Yale / missionary photo projects: "Interior of church/chapel …" worldwide — no Oceanic cue in title.
  if (/\binterior(?:\s+view)?\s+of\b/i.test(tl) && /\b(church|chapel|cathedral|basilica|mission chapel|baptist church)\b/i.test(tl)) {
    if (/\b(congo|brazzaville|kinshasa|kisantu|kafubu|kimpako|lubumbashi|senegal|dacca|dakar|rwanda|cameroon|benin|madagascar|algeria|bignona|fianarantsoa|sichuan|chengdu|jinan|nanjing|nanking|qingzhou|shaoxing|wuhan|beijing|shanghai|guangzhou|zhejiang|shandong|hubei|hunan|korea|akono|german east africa|nyundo|tumba|parakou|algiers|kumler memorial|nanjing shi)\b/i.test(tl)) {
      return true;
    }
  }
  // Wrong-region leakage common in Yale/DPLA/NYPL metadata.
  if (/\b(india|gond people|west bengal|uttar pradesh|sichuan|mount emei|éméi|emeishan|bas relief panels at temple,?\s*mount)\b/i.test(tl)) return true;
  if (/\b(south carolina|rice fields in south carolina)\b/i.test(tl)) return true;
  if (/\bpicasso,?\s*pablo\b/i.test(tl)) return true;
  if (/\b(george cruikshank|cruikshank).*falstaff/i.test(tl)) return true;
  if (/\blizars,?\s*w\.\s*h\.\b/i.test(tl) && /\bsouth carolina\b/i.test(tl)) return true;
  return false;
}

function artsCraftsNoiseReject(text) {
  var t = (text || '').toLowerCase();
  if (!t.trim()) return false;

  // Luca della Robbia (quattrocento) — not British art pottery; allow Liverpool/Birkenhead studio.
  if (/\bluca\s+della\s+robbia\b/i.test(text) && !/\bdella\s+robbia\s+pottery\b/i.test(t)) return true;

  // US Civil War documentary — "arts" in "Fine Arts" or fair copy should not qualify.
  if (/\b(camp at cumberland|cumberland landing)\b/i.test(t) && /\b(gardner|union army|federal|confederate|peninsula campaign|civil war)\b/i.test(t)) return true;

  // Denys van Alsloot — Brussels Ommegang 1615; not 19th-c Arts & Crafts.
  if (/\b(van alsloot|denys van alsloot)\b/i.test(t)) return true;
  if (/\bommegang\b/i.test(t) && /\b(brussels|1615|senior guilds)\b/i.test(t)) return true;

  return false;
}

module.exports = {
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
  divinationNoiseReject,
  grimoiresNoiseReject,
  hermeticNoiseReject,
  alchemyNoiseReject,
  surrealismNoiseReject,
  bestiariesHerbalsNoiseReject,
  monstersNoiseReject,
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
  antiqueMapsNoiseReject,
  northAmericanIndigenousNoiseReject,
  mesoamericanPreColumbianNoiseReject,
  mesoamericanHasBoundedPositive,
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
  artsCraftsNoiseReject,
  anatomyNoiseReject,
  pacificOceaniaGeographyNoiseReject,
};
