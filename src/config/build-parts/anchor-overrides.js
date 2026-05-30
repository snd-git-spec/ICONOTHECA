'use strict';
/**
 * Extracted from build-themes.js — edit here or re-run scripts/extract-build-themes-parts.js
 */
const ANCHOR_OVERRIDES = {
  theosophy: [
    'odilon redon',           'gustave moreau mystical',
    'spiritualism séance',    'mesmerism trance',
    'swedenborg spirit',      'eliphas levi',
    'theosophical society',   'golden dawn occult',
    'hilma klint',            'steiner anthroposophy',
    'blavatsky theosophy',    'thought forms colour',
    'symbolism mystical',     'salon rose croix',
    'occult revival esoteric','rider waite tarot',
    'crowley thelema',        'spirit levitation medium',
    'automatic writing',      'ectoplasm medium',
    'khnopff symbolist',      'jan toorop symbolism',
    'psychical research',     'carlos schwabe',
    'akashic esoteric',       'astral body spirit',
  ],

  kabbalah: [
    'kabbalah',               'jewish mysticism',
    'sephirot tree of life',  'zohar manuscript',
    'kabbalistic diagram',    'hebrew manuscript illuminated',
    'sefer yetzirah',         'lurianic kabbalah',
    'shiviti plaque',         'hebrew amulet kabbalah',
    'ten sefirot',            'kabbalistic tree',
    'kabbalah jewish',        'mystical judaism',
    'hebrew occult',          'golem kabbalah',
  ],

  astrology: [
    'astrology',              'zodiac illuminated',
    'celestial sphere diagram','horoscope medieval',
    'astronomical manuscript','zodiac signs',
    'astrolabe instrument',   'planetary hours',
    'constellation diagram',  'celestial globe',
    'medieval astrology',     'arabic astronomy',
    'zodiac wheel',           'birth chart horoscope',
    'heavenly spheres',       'armillary sphere',
    // High-recall for museum + Commons (ultraFocus recall list is anchor-only, ≤4 words)
    'star atlas',             'celestial chart',
    'celestial map',          'moon phases',
    'horoscope chart',        'solar eclipse',
  ],

  rosicrucian: [
    'rosicrucian order',      'rosicrucian symbol',
    'fama fraternitatis',     'chymical wedding',
    'robert fludd',           'michael maier alchemy',
    'atalanta fugiens',       'hermetic rosicrucian',
    'christian rosenkreutz',  'alchemical rosicrucian',
    'occult rosicrucian',     'gold und rosenkreuz',
  ],

  hermetic: [
    'hermeticism',            'hermetic philosophy',
    'hermes trismegistus',    'emerald tablet',
    'corpus hermeticum',      'ficino hermetic',
    'hermetic diagram',       'as above so below',
    'tabula smaragdina',      'poimandres',
    'hermetic manuscript',    'neoplatonism occult',
    'marsilio ficino',        'hermetic magic',
  ],

  // ── Gnosticism — 'pleroma' (7 chars) matched botanical genus Pleroma kunthianum ──
  // 'pleroma' is now in ANCHOR_GENERIC; use compound terms only for Gnostic content.
  gnostic: [
    'gnosticism art',          'nag hammadi codex',
    'demiurge gnostic',        'sophia wisdom gnostic',
    'valentinian gnosis',      'gnostic cosmology art',
    'abraxas magical gem',     'pistis sophia text',
    'manichean manuscript',    'cathar heresy art',
    'archons gnostic',         'gospel thomas gnostic',
  ],

  // ── Color Field Art — 'field' (5 chars) matched military "field mounting, gun
  // position"; 'color' too generic. Use artist names and specific movement terms. ──
  color_field: [
    'rothko color field',      'helen frankenthaler stain',
    'morris louis acrylic',    'kenneth noland chevron',
    'barnett newman zip',      'washington color school',
    'color field painting',    'stain painting canvas',
    'jules olitski spray',     'sam gilliam drape',
    'frankenthaler abstract',  'color field abstract',
  ],

  // ── Land Art — 'land' (4 chars) matched Dutch "op het land" (countryside), Danish
  // landscape paintings, and bridge construction photos. Require earthwork specifics.
  land_art: [
    'robert smithson earthwork', 'spiral jetty smithson',
    'walter de maria lightning',  'andy goldsworthy nature',
    'christo wrapped',           'nancy holt sun tunnels',
    'double negative heizer',    'earth art sculpture',
    'land art installation',     'richard long walk art',
    'earthwork environment art', 'michael heizer earthwork',
  ],

  // ── Bauhaus — bare 'bauhaus' returns items from Bauhaus University Weimar library
  // that are NOT Bauhaus art (classical ornament books, religious images, archaeology).
  // Require specific Bauhaus school artists/workshop terms. ─────────────────────────
  bauhaus: [
    'bauhaus school art',       'walter gropius design',
    'moholy-nagy bauhaus',      'paul klee bauhaus',
    'kandinsky bauhaus',        'bauhaus workshop',
    'herbert bayer typography', 'anni albers weaving',
    'oskar schlemmer stage',    'mies van der rohe',
    'bauhaus typography art',   'joost schmidt poster',
  ],

  // First-fetch variety: movement + several named designers (not bare "arts").
  arts_crafts: [
    'arts and crafts movement',  'william morris wallpaper',
    'walter crane illustration', 'kelmscott press chaucer',
    'burne-jones tapestry',      'philip webb architect',
    'c.f.a voysey pattern',      'charles rennie mackintosh',
    'charles robert ashbee',     'william de morgan ceramic',
    'guild of handicraft',       'morris strawberry thief',
  ],

  // ── Surrealism (expanded) — anchors must be artist/work-object oriented ─────────
  // Bare “surrealism/surrealist” pulls library text records (NYPL agreements, pamphlets)
  // and slows time-to-first-artwork. Use high-recall artist + medium phrases instead.
  surrealism_expanded: [
    // Broad terms first — highest recall, seeds the pool within seconds
    'surrealist painting',    'surrealist collage',
    'surrealist drawing',     'surrealist photograph',
    // Core artists — diversify results after initial pool is seeded
    'salvador dali',          'rene magritte',
    'max ernst collage',      'joan miro painting',
    'yves tanguy',            'andre masson drawing',
    'man ray photograph',     'meret oppenheim object',
    'dorothea tanning',       'leonora carrington',
    'remedios varo',          'kay sage',
    'giacometti sculpture',   'claude cahun photograph',
    'hans arp sculpture',     'toyen surrealist',
  ],

  // ── Group of Seven — 'group' alone could match any "group of" anything. ──────────
  group_of_seven: [
    'group of seven canada',    'tom thomson algonquin',
    'lawren harris canadian',   'a.y. jackson landscape',
    'arthur lismer canadian',   'fredrick varley painting',
    'j.e.h. macdonald',        'frank carmichael art',
    'canadian wilderness art',  'algonquin park painting',
    'franklin carmichael',      'emily carr canadian',
  ],

  // ── High Renaissance — 'renaissance' (9 chars) matched "'Renaissance' Fringe"
  // silk textile. Now in ANCHOR_GENERIC; anchors must use specific High Renaissance
  // artists and concepts only. ─────────────────────────────────────────────────────
  high_renaissance: [
    'raphael sistine',          'michelangelo sistine',
    'leonardo sfumato',         'titian venetian',
    'bramante architecture',    'raphael madonna',
    'michelangelo sculpture',   'giorgione venetian',
    'high renaissance italy',   'leonardo cartoon',
    'veronese painting',        'tintoretto venice',
  ],

  // ── Mexican Muralism — 'movement' from 'muralist movement' matched "Movement" by
  // Marsden Hartley (American modernist). Now in ANCHOR_GENERIC. ───────────────────
  mexican_muralism: [
    'diego rivera mural',       'jose clemente orozco',
    'david siqueiros mural',    'frida kahlo painting',
    'mexican muralismo',        'rivera detroit mural',
    'orozco guadalajara',       'siqueiros pollock',
    'tres grandes mexico',      'rivera rockefeller mural',
    'rufino tamayo',            'mexican national mural',
  ],

  // ── Academic Art (key: 'academic') — no MUST_MATCH existed ─────────────────────
  academic: [
    'academic painting salon',  'salon des beaux-arts',
    'bouguereau academic',      'cabanel painting',
    'academic figure painting', 'ecole des beaux arts',
    'salon exhibition painting','academic nude',
    'leighton academic art',    'gerome academic',
    'meissonier historical',    'academic realism art',
  ],

  // ── Neoclassical Art (key: 'neoclassicism') — no MUST_MATCH existed ─────────────
  neoclassicism: [
    'neoclassicism painting',   'david neoclassical',
    'canova neoclassical',      'thorvaldsen sculpture',
    'ingres neoclassical',      'poussin classical',
    'neoclassical architecture','flaxman outline',
    'homer iliad neoclassical', 'winckelmann classical',
    'mengs neoclassical',       'angelica kauffmann',
  ],

  // ── Musical Instruments — broaden instrument spread & avoid ambiguous anchors ──
  // Avoid: harp/oud alone (pubs/streets; Dutch "Oud-*"). Push winds/brass/percussion/keys early.
  musical_instruments: [
    'musical instruments art',  'instrument still life',
    'music lesson painting',    'angel musician',
    'pipe organ',               'harpsichord player',
    'piano player painting',    'violin maker',
    'trumpet player',           'trombone player',
    'french horn',              'sackbut instrument',
    'clarinet player',          'oboe player',
    'bassoon player',           'saxophone player',
    'flute player',             'recorder instrument',
    'bagpipe player',           'shawm instrument',
    'drum player',              'timpani drum',
    'xylophone',                'gamelan ensemble',
    'mbira instrument',         'balafon instrument',
  ],

  // Animals in Art — compound anchors; avoid bare crane/fox/bear (surnames, idioms).
  animals_in_art: [
    'animals in art',           'animal painting',
    'bestiary illuminated',     'natural history animal',
    'zoological illustration',  'zoomorphic art',
    'cave art animal',          'Scythian animal style',
    'equestrian portrait',      'falconry manuscript',
    'dead game still life',     'ornithology plate',
    'animal bronze figurine',   'hunting carpet animal',
    'Audubon bird',             'George Stubbs horse',
  ],

  divination: [
    'tarot',                  'palmistry',
    'fortune telling',        'chiromancy',
    'divination',             'crystal ball',
    'fortune teller',         'oracle',
    'cartomancy',             'geomancy',
    'scrying',                'playing cards fortune',
    'prophecy',               'sibyl oracle',
  ],

  witchcraft: [
    'witchcraft',             'witch sabbath',
    'sorcery',                'magic spell',
    'witches',                'black magic',
    'devil compact',          'witch trial',
    'hex curse',              'folk magic',
    'conjuring spirits',      'necromancy',
  ],

  demonology: [
    'demon',                  'devil',
    'fallen angels',          'lucifer',
    'demonic possession',     'exorcism',
    'angel hierarchy',        'satan',
    'succubus incubus',       'grimoire demons',
    'hell torment',           'demonology',
  ],

  ceremonial: [
    'ceremonial magic art',   'grimoire illustration',
    'sigil magic art',        'solomonic magic ritual',
    'key of solomon art',     'enochian magic john dee',
    'summoning ritual art',   'magical talisman art',
    'occult ritual circle',   'pentacle ritual art',
    'goetia ritual',          'magic manuscript art',
  ],

  freemasonry: [
    'freemasonry',            'masonic',
    'freemasons',             'lodge ceremony',
    'masonic symbol',         'masonic ritual',
    'compass square masonry', 'masonic apron',
    'temple solomon masonic', 'masonic art',
  ],

  natural_magic: [
    'natural magic',          'paracelsus',
    'agrippa occult',         'occult philosophy',
    'wonders nature',         'sympathetic magic',
    'herbal medicine magic',  'elemental spirits',
    'alchemy nature',         'cornelius agrippa',
  ],

  monsters: [
    'dragon fire',            'chimera monster',
    'griffin beast',          'basilisk serpent',
    'leviathan sea',          'manticore creature',
    'sea serpent',            'wyvern dragon',
    'cyclops giant',          'minotaur labyrinth',
    'gorgon medusa',          'hydra hercules',
    'fantastical beast',      'mythical creature',
    'demons grotesque',       'gargoyle gothic',
  ],

  mythology: [
    'mythology',              'mythological',
    'greek gods',             'roman gods',
    'hercules',               'zeus jupiter',
    'venus aphrodite',        'mars war god',
    'olympus gods',           'odyssey',
    'ovid metamorphoses',     'bacchus dionysus',
  ],

  saints: [
    'saint martyrdom',        'saint jerome',
    'saint sebastian',        'stigmata',
    'saint catherine',        'virgin mary',
    'hagiography',            'religious ecstasy',
    'saint francis',          'paradise heaven',
    'saint george dragon',    'reliquary',
  ],

  rosicrucian: [
    'rosicrucian order',           'rosy cross symbol',
    'fama fraternitatis',          'chymical wedding',
    'christian rosenkreutz',       'confessio fraternitatis',
    'gold und rosenkreuz',         'salon rose croix',
    'robert fludd hermetic',       'michael maier alchemist',
    'atalanta fugiens',            'andreae rosicrucian',
    'hermetic brotherhood art',    'alchemical emblem rosicrucian',
    'paracelsian philosophy art',  'rosicrucian manuscript',
  ],

  apocalypse: [
    // Must reference actual apocalyptic/prophetic imagery — NOT medical "judgement" texts
    'apocalypse','revelation','four horsemen','last judgment',
    'antichrist','apocalyptic','angel trumpet revelation',
    'beast revelation','whore babylon','armageddon',
    'judgement day biblical','end of world illustration',
    'beatus apocalypse','durer apocalypse','apocalypse woodcut',
    'apocalypse manuscript illuminated','prophecy vision divine',
    'millennial prophecy','dies irae','second coming christ',
    'new jerusalem','book of revelation','seven seals',
  ],

  // ── Folk / syncretic religion themes — need specific, compound anchors ────────
  // Generic single words like "altar", "charm", "catholic" are in ANCHOR_GENERIC
  // so anchors here must rely on compound phrases and specific proper nouns.

  balkan_folk_magic: [
    'balkan folk magic',      'south slavic ritual',
    'serbian folk magic',     'bulgarian folk magic',
    'romanian folk magic',    'macedonian folk charm',
    'slavic evil eye',        'balkan folklore magic',
    'zmaj dragon',            'kukeri ritual',
    'karakonjul demon',       'vukodlak vampire',
    'samodiva fairy',         'rusalka spirit',
    'basme incantation',      'vestica witch',
    'hala storm demon',       'zduhac shaman',
    'evil eye amulet balkan', 'folk healing balkan',
  ],

  brazilian_umbanda: [
    'umbanda',                'candomble',
    'candomblé',              'macumba ritual',
    'afro-brazilian religion','afro brazilian ritual',
    'orixas spirit',          'exu spirit',
    'iemanja',                'ogum orixa',
    'terreiro religion',      'umbandista',
    'kardecismo spiritism',   'yoruba brazil',
    'caboclo spirit',         'preto velho',
    'quimbanda',              'batuque ritual',
  ],

  filipino_folk_catholicism: [
    'santo nino philippines', 'anting anting amulet',
    'babaylan shaman',        'pasyon philippine',
    'philippine folk religion','santos philippines',
    'philippine syncretism',  'visayan folk ritual',
    'tagalog folk magic',     'anito philippines',
    'aswang folklore',        'albularyo healer',
    'engkanto spirit',        'diwata philippines',
    'sinakulo philippine',    'barong tagalog ceremony',
  ],

  medieval: [
    'medieval',               'illuminated manuscript',
    'gothic art',             'middle ages',
    'knight armor',           'heraldry medieval',
    'gothic cathedral',       'feudal society',
    'crusades',               'troubadour',
  ],

  manuscripts: [
    'illuminated manuscript', 'manuscript illustration',
    'medieval book',          'book of hours',
    'codex',                  'vellum manuscript',
    'scriptorum',             'decorated initial',
    'marginalia',             'medieval miniature',
  ],

  bestiaries: [
    'bestiary',               'medieval bestiary',
    'manuscript animals',     'fantastical creatures',
    'natural history medieval','allegorical animals',
    'pelican piety',          'unicorn medieval',
    'phoenix bird',           'dragon bestiary',
  ],

  botanical: [
    'botanical illustration', 'plant engraving',
    'herbal woodcut',         'botany plate',
    'flower anatomy',         'medicinal plants',
    'herbarium',              'botanical print',
    'genus species plant',    'flora illustrated',
  ],

  zoological: [
    'natural history engraving','animal illustration',
    'zoology plate',          'natural history print',
    'fauna illustrated',      'species engraving',
    'ornithology plate',      'fish illustration',
    'insect engraving',       'natural history book',
  ],

  anatomy: [
    'anatomy',                'anatomical illustration',
    'human body diagram',     'vesalius',
    'muscle anatomy',         'skeleton diagram',
    'anatomical plate',       'dissection engraving',
    'medical illustration',   'organ diagram',
  ],

  maps: [
    'antique map',            'old map',
    'cartography',            'historical map',
    'atlas map',              'sea chart',
    'portolan chart',         'mappa mundi',
    'celestial map',          'city plan historical',
  ],

  engraving: [
    'engraving',              'etching',
    'woodcut print',          'old master print',
    'intaglio',               'copperplate engraving',
    'durer engraving',        'rembrandt etching',
    'print master',           'burin engraving',
  ],

  // Screen printing — avoid bare "screen printing" as first-pass anchor (Europeana noise)
  screen_printing: [
    'warhol silkscreen',      'andy warhol silkscreen',
    'corita kent screenprint','sister corita screenprint',
    'roy lichtenstein silkscreen','rauschenberg screenprint',
    'victor moscoso screenprint','wes wilson poster psychedelic',
    'paolozzi screenprint',   'josef albers screenprint',
    'serigraphy fine art',    'silkscreen pop art',
    'psychedelic poster screen','concert poster screenprint',
    'screenprint poster design','fluorescent screen print',
  ],

  emblem: [
    'alciato emblembuch','alciati emblematum libellus',
    'quarles emblems divine','wither collection emblemes',
    'whitney choice emblemes','peacham minerva britanna',
    'impresa device heraldic','picta poesis symbolic',
    'jesuit emblem book','symbolic engraving motto verse',
    'ripa iconologia allegory','paradin devises heroical',
    'emblem book renaissance baroque','emblematic illustration text',
  ],

  vanitas: [
    'vanitas',                'memento mori',
    'skull death',            'hourglass time',
    'candle snuffed',         'decay mortality',
    'momento mori',           'still life death',
    'bones death reminder',   'transience life',
  ],

  prehistoric: [
    'cave painting',          'paleolithic art',
    'rock art',               'prehistoric',
    'cave art',               'neolithic art',
    'stone age art',          'lascaux cave',
    'megalith stone circle',  'prehistoric figure',
  ],

  ancient_egypt: [
    'ancient egypt',          'egyptian hieroglyphs',
    'papyrus egyptian',       'book of the dead',
    'pharaoh',                'egyptian gods',
    'ra osiris egypt',        'mummy',
    'egyptian tomb painting', 'sphinx egypt',
  ],

  celtic: [
    'celtic art',             'knotwork',
    'illuminated gospel',     'book of kells',
    'celtic manuscript',      'druid',
    'celtic mythology',       'spiral celtic',
    'irish illumination',     'celtic cross',
  ],

  norse: [
    'norse mythology',        'viking art',
    'runestone',              'odin',
    'thor mythology',         'norse gods',
    'valhalla',               'ragnarok',
    'viking artifact',        'norse cosmology',
  ],

  // Label is broad (Antiquity · Myth & Early Art); anchors stay retrieval-focused, not UI copy.
  slavic: [
    'slavic',
    'slavic pre christian',
    'bilibin fairy tale',
    'russian lubok woodcut',
    'ivan tsarevich firebird',
    'baba yaga hut illustration',
    'slavic mythology illustration',
  ],

  byzantine: [
    // Must be Byzantine/Orthodox sacred art — NOT classical mythology
    'byzantine icon','orthodox icon','byzantine mosaic','byzantine art',
    'gold background icon','pantocrator','byzantine manuscript',
    'theotokos','deesis','iconostasis','hagiography',
    'byzantine illuminated','orthodox fresco','byzantine enamel',
    'byzantine ivory','kontakion','byzantine church mosaic',
    'byzantine emperor portrait','byzantine empress icon',
    'byzantine cross','greek orthodox','coptic icon','syriac icon',
  ],

  islamic: [
    'islamic art',            'quran illuminated',
    'arabic calligraphy',     'persian miniature painting',
    'islamic geometric art',  'arabesque ornament',
    'mughal miniature',       'ottoman illuminated',
    'mamluk manuscript',      'safavid painting',
  ],

  sufi: [
    'sufi',                   'rumi poetry',
    'dervish whirling',       'persian mystical',
    'sufi poetry illustrated','masnavi illustration',
    'sufi saint',             'mystic islam',
  ],

  buddhist: [
    'thangka',                'bodhisattva mandala',
    'buddha statue art',      'prajnaparamita sutra',
    'tibetan buddhist art',   'zen painting japan',
    'amitabha paradise',      'avalokitesvara figure',
    'buddhist manuscript',    'bodhisattva statue',
    'jataka tales',           'nirvana buddha',
  ],

  // ── Chinese Sacred & Taoist — requires Taoist-specific terms, NOT bare 'chinese' ─
  // 'chinese' alone matches export porcelain, butcher paintings, genre scenes, etc.
  chinese: [
    'taoist deity painting',  'daoist immortal',
    'jade emperor',           'eight immortals',
    'daoist cosmology',       'yin yang cosmology',
    'laozi illustration',     'zhuangzi art',
    'taoist ritual painting', 'three purities',
    'taoist manuscript',      'daoist temple art',
    'celestial master',       'neidan alchemy',
    'taoist heaven diagram',  'chinese mythology art',
    'chinese gods painting',  'monkey king journey',
  ],

  shinto: [
    'shinto',                 'kami spirit',
    'shrine japan',           'shinto ritual',
    'torii gate',             'shinto deity',
    'japanese sacred',        'amaterasu',
  ],

  sikh: [
    'sikh art',               'guru nanak',
    'sikhism',                'gurudwara',
    'sikh scripture',         'khalsa warrior',
    'punjabi art',            'sacred sikh',
  ],

  // ── 'shrine' and 'smith' are now in ANCHOR_GENERIC, so these use compound anchors ─
  druze: [
    'druze',                  'druze calligraphy',
    'druze manuscript',       'druze religious art',
    'druze star symbol',      'jethro druze',
    'druze community lebanon','druze architecture',
    'druze nabi shu\'ayb',    'druze maqam',
  ],

  mormon: [
    'latter day saints art',  'book of mormon',
    'lds art',                'mormon pioneer art',
    'arnold friberg painting','salt lake temple art',
    'brigham young portrait', 'nauvoo temple',
    'joseph smith jr portrait','restoration gospel art',
    'pioneer utah art',       'mormon tabernacle',
  ],

  west_african: [
    'yoruba art',             'benin bronze',
    'african mask',           'african sculpture',
    'ife art',                'dogon art',
    'kuba kingdom',           'west african',
  ],

  steppe_nomad: [
    'scythian gold',          'steppe nomad',
    'animal style art',       'sarmatian',
    'nomadic art',            'eurasian steppe',
    'kurgan artifact',        'belt plaque',
  ],

  // ── Japanese period themes — bare period names match Norwegian place names ──
  // (e.g. "Brennheian", "Sjøheian" from Arkiv i Nordland match bare 'heian')
  // and "Edo floats" (aircraft pontoons) match bare 'edo'

  heian: [
    'heian period japan',     'heian court art',
    'yamato-e heian',         'heian emaki',
    'fujiwara art',           'genji monogatari',
    'heian buddhism art',     'heian sculpture japan',
    'kana calligraphy heian', 'heian era japan',
    'japanese esoteric',      'heian imperial',
  ],

  edo: [
    'ukiyo-e woodblock',      'edo period japan',
    'kano school painting',   'rinpa school art',
    'tokugawa shogunate art',  'nishiki-e print',
    'hokusai',                'hiroshige',
    'sharaku actor print',    'edo japan art',
    'kanemasu edition',       'edo printmaker',
  ],

  nara: [
    'nara period japan',      'nara buddhist art',
    'nara jidai',             'todai-ji sculpture',
    'tenpyo art',             'nara era japan',
    'shosoin treasure',       'nara painting japan',
    'nara imperial art',      'nara japan art',
  ],

  kamakura: [
    'kamakura period japan',  'kamakura buddhist art',
    'zen kamakura',           'kamakura shogunate art',
    'kamakura sculpture',     'daibutsu kamakura',
    'kamakura era japan',     'kamakura japan art',
    'raigo painting kamakura','kamakura portrait',
  ],

  // ── Previously undefined themes — no anchors or MUST_MATCH existed ───────────
  // Without these, isRelevant() returns true for EVERYTHING and any search
  // result passes, producing wildly irrelevant items.

  lao: [
    'lao palm leaf manuscript','lao buddhist text',
    'laotian manuscript',     'lao sutra',
    'lan xang kingdom',       'lao folktale art',
    'luang prabang manuscript','lao ritual text',
    'lao wat manuscript',     'pha lak pha lam',
    'lao cosmology text',     'lao poetry manuscript',
  ],

  khitai: [
    'khitan art',             'liao dynasty art',
    'khitan scroll',          'liao empire painting',
    'khitan bronze',          'khitan tomb painting',
    'liao dynasty buddhist',  'khitan nomadic art',
    'yelü dynasty art',       'inner mongolia liao',
    'khitan metalwork art',   'liao dynasty pagoda',
  ],

  nanzhao: [
    'yunnan buddhist sculpture','three pagodas yunnan',
    'chongsheng temple dali',   'dali kingdom china',
    'yunnan buddhist art',      'nanzhao buddhist',
    'nanzhao',                  'nanzhao dali',
    'southwest china buddhist', 'yunnan bronze buddhist',
    'dali kingdom sculpture',
  ],

  gaya: [
    'gaya confederacy',       'gaya kingdom korea',
    'gimhae pottery',         'gaya tomb artifact',
    'gaya iron armor',        'gaya culture korea',
    'kaya pottery',           'daegaya art',
    'ara gaya',               'gaya burial goods',
    'gaya horse trapping',    'iron age korea gaya',
  ],

  // ── African themes with name-collision risk ────────────────────────────────
  // koma: Japanese lacquer family 'Koma' (4 chars - excluded from anchor RE anyway)
  //       but auto-generated anchors include bare 'koma' → use compound anchors only
  koma: [
    'koma culture ghana',     'northern ghana terracotta',
    'koma mound site',        'koma terracotta figure',
    'koma iron age art',      'koma people faso',
    'koma figurine ghana',    'ancient ghana terracotta',
  ],

  // palo: Spanish for tree/stick - 'palo' is 4 chars so not in anchor RE, but
  //       use compound anchors to improve search quality
  palo: [
    'palo mayombe religion',  'palo monte afro cuban',
    'palo nganga ritual',     'prenda figure palo',
    'afro cuban palo',        'nkisi malongo palo',
    'palo monte ceremony',    'regla palo monte',
  ],

  // valdivia: 'valdivia' (8 chars) causes anchor/searchTerm match to 'Valdivia gayana'
  //           (a plant) and the Chilean city — use non-'valdivia' compound anchors
  valdivia: [
    'real alto ecuador',      'preceramic andean figurine',
    'early andean terracotta','ecuadorian figurine ancient',
    'manabi coast figurine',  'ecuador 3000 bce pottery',
    'guayas basin ancient',   'ancient coastal ecuador',
  ],

  // bangwa: Cameroonian grassfields — use specific compound terms
  bangwa: [
    'bangwa cameroon',        'bangwa figure cameroon',
    'bangwa queen mother',    'bangwa mask cameroon',
    'fontem kingdom art',     'bangwa kingdom figure',
    'bangwa art cameroon',    'bamileke bangwa',
  ],

  // tellem: Mali cliff-dwellers — add 'tellem mali' compound anchors
  tellem: [
    'tellem mali',            'tellem figure mali',
    'tellem textile mali',    'bandiagara tellem',
    'tellem cliff dwelling',  'tellem wooden figure',
    'dogon predecessor',      'tellem artifact mali',
  ],

  khotanese: [
    'khotanese art',          'khotan oasis',
    'khotanese manuscript',   'khotan painting',
    'khotanese textile',      'khotan silk road',
    'khotan dunhuang',        'khotanese scroll',
    'saka khotan',            'khotan kingdom art',
    'hotan ancient',          'khotan stein',
  ],

  symbolism: [
    'symbolist painting',     'symbolism art',
    'mystical symbolism',     'gustave moreau',
    'odilon redon',           'symbolist',
    'jan toorop',             'fernand khnopff',
  ],

  visionary: [
    'visionary art',          'william blake',
    'prophetic vision',       'apocalyptic vision',
    'mystical vision',        'blake illuminated',
    'spiritual vision',       'symbolic dream',
  ],

  art_nouveau: [
    'art nouveau',            'alphonse mucha',
    'jugendstil',             'nouveau design',
    'art nouveau poster',     'nouveau ornament',
    'klimt',                  'toulouse-lautrec',
  ],

  // ── Church of Satan — bare 'church' matches any church history book; bare 'satan'
  // matches Bible books (IA full-text finds 'satan' in Corinthians, Mark, Luke, John).
  // Must require LaVey-specific compound terms only. ──────────────────────────────
  church_of_satan: [
    'lavey satanism',              'laveyan ritual art',
    'satanic bible art',           'church satan ritual',
    'baphomet sigil',              'satanic mass imagery',
    'black mass ritual art',       'order trapezoid satan',
    'satanic pentagram ritual',    'nine satanic statements',
    'sigil baphomet art',          'satanic altar art',
    'black house lavey',           'anton lavey portrait',
  ],

  // ── Chaos Magic — 'servitor' (8 chars) alone matched "author of The Servitor"
  // (1716 poem); bare 'chaos' matched horse care manuals via stray word occurrences.
  // All anchors must be compound; 'egregore', 'austin osman' are specific enough. ──
  chaos_magic: [
    'chaos magick art',            'austin osman spare',
    'sigil magic art',             'egregore ritual art',
    'servitor chaos magic',        'peter carroll chaos',
    'chaos sphere symbol',         'eight arrows chaos',
    'liber null art',              'chaos gnosis',
    'chaos magic ritual',          'spare sigil method',
  ],

  // ── Greek Folk Magic — bare 'greek' (5 chars) matches any artwork with
  // "Greek, Attic" in the artist attribution; must require compound folk-magic terms.
  greek_folk_magic: [
    'greek curse tablet',          'defixio binding spell',
    'katadesmoi tablet',           'greek binding magic',
    'greek amulet spell',          'greek necromancy art',
    'greek magic papyri',          'greek divination art',
    'greek hecate ritual',         'greek underworld magic',
    'voces magicae',               'greek magical gem',
  ],

  // ── Anthroposophy — 'inner' from 'inner light steiner' matched "Inner Circuits"
  // (Chicago Plan title); 'diagram' from 'steiner lecture diagram' matched Tibetan
  // manuscripts "with Diagrams". Both now in ANCHOR_GENERIC. Use only longer, more
  // specific compound terms unique to Steiner's movement. ─────────────────────────
  anthroposophy: [
    'rudolf steiner art',          'eurythmy performance art',
    'goetheanum architecture',     'anthroposophical painting',
    'steiner watercolour painting','steiner blackboard drawing',
    'waldorf school art',          'anthroposophy movement art',
    'steiner spiritual science',   'biodynamic farming art',
    'steiner colour therapy',      'anthroposophical school',
  ],

  // ── Women Alchemists — no MUST_MATCH existed; accepted everything including
  // "Two Women on the Shore" (Munch) via undefined filter. ─────────────────────────
  alchemy_women: [
    'woman alchemist',             'female alchemist',
    'alchemist woman painting',    'women alchemist art',
    'soror mystica',               'mary prophetissa',
    'cleopatra alchemist',         'female philosopher stone',
    'alchemical women',            'isis alchemy',
    'ostanes alchemist',           'zosimos woman',
  ],

  // ── Haitian Vodou — no MUST_MATCH existed; accepted everything. ─────────────────
  haitian_vodou_expanded: [
    'haitian vodou',               'voodoo haiti ritual',
    'loa spirit haiti',            'haitian veve',
    'haitian spirit possession',   'haitian houngan',
    'haitian mambo ritual',        'haitian ceremony art',
    'vodou flag haiti',            'drapo vodou',
    'haitian sacred art',          'bokor haiti',
  ],

  // ── Finnish Noita — no MUST_MATCH existed; Finna furniture catalogues were passing ─
  // 'noita' is Finnish for witch/shaman; Finna returns any Finnish content containing
  // that word including office furniture descriptions from 1958.
  finnish_noita: [
    'finnish noita',               'noita kalevala',
    'noita suomalainen',           'tietäjä finland',
    'finnish shaman',              'kalevala witch',
    'suomalainen noita',           'loitsu kalevala',
    'karhunpeijaiset',             'shamanistic finland',
    'gallen-kallela kalevala',     'finnish folk magic',
  ],

  // ── Hungarian Folk Magic — bare 'hungarian' matches political posters, furniture ─
  // MUST_MATCH must require folk magic compound terms, NOT bare 'hungarian'.
  hungarian_folk_magic: [
    'hungarian folk magic',        'táltos shaman',
    'magyar folk charm',           'hungarian shamanism',
    'táltosok ritual',             'hungarian witch',
    'boszorkány hungarian',        'hungarian magical',
    'magyar ráolvasás',            'hungarian folk spell',
    'hungarian talisman',          'magyar népi',
  ],

  // ── Martinism — 'saint-martin' (hyphenated, 12 chars) matches Paris address ─────
  // "325 rue Saint-Martin" in Jean Paul Gaultier fashion show details.
  // 'saint-martin' now in ANCHOR_GENERIC; all anchors use 'martinism' compound only.
  martinism: [
    'martinism occult',            'martinist lodge art',
    'pasqually illuminism',        'saint-martin mystic',
    'elus coens',                  'martiniste order',
    'papus martinism',             'reintegration martinism',
    'unknown philosopher',         'saint-martin theosoph',
    'waite martinism',             'martinez pascalis',
  ],

  // ── Finnish Noita — no MUST_MATCH or ANCHOR_OVERRIDES existed; accepted everything.
  // UI key is 'witchcraft_finnish'. 'noita' = Finnish for witch/shaman; Finna returns
  // unrelated items (furniture catalogues, travel brochures) tagged with 'noita'. ───
  witchcraft_finnish: [
    'noita shamaani',              'suomalainen shamanismi',
    'gallen-kallela kalevala',     'kalevala mythology art',
    'finnish folk magic',          'noitarumpu shaman drum',
    'tietäjä shamaani',            'loitsut noita',
    'vainamoinen shaman',          'suomalainen tietäjä',
    'noita ritual',                'finnish shamanism art',
  ],

  // ── Hungarian Folk Magic — bare 'hungarian' matches any Hungarian item including
  // political posters (MDF 1990), street scenes, and modern photography. ───────────
  hungarian_folk_magic: [
    'táltosok shaman',             'táltos hungarian shaman',
    'hungarian folk magic',        'hungarian folk charm',
    'regös ritual',                'hungarian shamanism',
    'garabonciás sorcerer',        'ördöngösség magic',
    'boszorkány witch',            'hungarian evil eye',
    'hungarian folk ritual',       'magyar varázslás',
    'kalotaszeg folk',             'erdélyi néphit',
  ],

  // ── Bön religion — MUST have compound anchors; bare 'bon' matches French word ──
  // "Les Bons Bourgeois" (Daumier), "Bon Marché" (department store), "Rosa Bon Silène"
  // (a rose), "bondefamilie i bøn" (Danish: peasant family in prayer) all match bare 'bon'.
  // All anchors must be compound phrases; 'bonpo' (5 chars) is specific enough.
  bon_expanded: [
    'bonpo religion',              'bon tibet',
    'yungdrung bon',               'zhang zhung culture',
    'bon shamanism',               'tibetan bon ritual',
    'bon monastery',               'bon deity figure',
    'bon cosmology text',          'tibetan pre-buddhist',
    'tonpa shenrab',               'bon manuscript',
  ],

  // ── Pacific Island themes — explicit anchors prevent generic word collisions ───
  // Without overrides, auto-generated anchors can include 'stick', 'tattoo',
  // 'carving', 'weaving', 'loom', 'tapa' — now in ANCHOR_GENERIC — leaking
  // matches to totally unrelated artworks from other cultures.

  caroline_islands: [
    'caroline islands micronesia', 'carolinian navigation tradition',
    'chuuk lagoon micronesia',     'chuukese traditional culture',
    'truk lagoon micronesia',      'federated states micronesia art',
    'ponape island ancient',       'caroline islands canoe',
  ],

  cook_islands: [
    'cook islands polynesia',      'rarotongan culture',
    'cook islands staff god',      'cook islands aitutaki',
    'rarotonga artifact',          'mangaia culture',
    'cook islands traditional',    'cook islander art',
  ],

  marshall_islands: [
    'marshall islands navigation', 'marshallese culture',
    'majuro atoll art',            'rebbelib navigation chart',
    'mattang stick chart',         'kwajalein ancient',
    'marshall islands mat art',    'micronesian navigation',
  ],

  hawaiian_expanded: [
    'hawaiian featherwork',        'hawaiian kapa cloth',
    'hawaii ancient art',          'hawaiian wooden figure',
    'heiau hawaii',                'king kamehameha art',
    'hawaiian petroglyph',         'pele hawaii deity',
    'hawaiian shark-tooth weapon', 'hawaii traditional',
  ],

  marquesas_expanded: [
    'marquesas islands polynesia', 'marquesan figure art',
    'nuku hiva artifact',          'hiva oa ancient',
    'marquesan art culture',       'marquesan adze',
    'marquesas tiki figure',       'marquesan canoe art',
  ],

  yapese: [
    'yap stone money',             'yapese stone money rai',
    'yap island micronesia',       'yap men meeting house',
    'yapese weaving',              'yapese chief regalia',
    'stone money yap',             'yap ethnographic photograph',
  ],

  kiribati: [
    'kiribati gilbert islands',    'i-kiribati culture',
    'kiribati shark-tooth armor',  'kiribati traditional',
    'tarawa ancient art',          'kiribati frigate bird',
    'gilbert islands art',         'kiribati warrior',
  ],

  micronesian: [
    'micronesian art',             'marshall islands stick chart',
    'rebbelib navigation chart',     'palauan storyboard carving',
    'nan madol ruins',             'yap stone money',
    'lelu ruins kosrae',           'latte stone guam',
    'marshallese navigation',      'micronesia ethnographic photograph',
  ],

  melanesian: [
    'melanesian mask art',         'papua spirit mask',
    'sepik river sculpture',       'asmat people art',
    'solomon islands artifact',    'vanuatu traditional art',
    'malangan figure new ireland', 'melanesian shield art',
    'new britain melanesian',      'oceanic melanesia art',
  ],

  fijian: [
    'fijian war club tabua',       'fijian masi cloth',
    'fijian pottery culture',      'fijian whale tooth',
    'fijian traditional art',      'fiji islands artifact',
    'fijian kava ceremony',        'fijian wooden figure',
  ],

  kosrae: [
    'lelu ruins kosrae',           'kosrae micronesia art',
    'kusaie island ancient',       'kosrae ancient culture',
    'kosrae traditional artifact', 'kosrae archaeology',
  ],

  // ── Consolidated folk magic umbrellas ────────────────────────────────────
  european_folk_magic: [
    'european folk magic','cunning folk charm','wise woman healing',
    'witch trial illustration','sabbath witchcraft','stregheria italian witch',
    'slavic witch art','celtic witchcraft','scandinavian trolldom',
    'hex sign powwow','balkan folk charm','greek evil eye amulet',
    'romanian strigoi','hungarian táltos','finnish noita shaman',
  ],
  north_american_folk_magic: [
    'hoodoo rootwork','conjure folk magic','pennsylvania dutch hex','hex sign',
    'pow-wow folk magic','braucherei','mojo bag','gris-gris',
    'gullah geechee root work','appalachian folk magic','ozark folk magic',
  ],

  southeast_asian: [
    'angkor wat bas relief','khmer apsara relief','bayon temple',
    'borobudur jataka relief','prambanan ramayana relief',
    'wayang kulit shadow puppet','balinese painting kamasan',
    'thai temple mural','burmese kammavaca manuscript',
    'cham sculpture vietnam','my son sanctuary cham',
    'vietnamese lacquer painting','thai lacquerware','indonesian batik textile',
    'songket textile','ikat textile',
    'dong son bronze drum','ifugao bulul figure','maranao okir brass',
    'khmer sandstone lintel','khmer bronze vishnu','sukhothai walking buddha',
    'ayutthaya buddha sculpture','dvaravati dharmachakra','bagan temple mural',
    'burmese kalaga tapestry','majapahit terracotta','srivijaya bronze buddha',
    'balinese lontar manuscript','wayang beber scroll','topeng mask bali',
    'barong mask bali','rangda mask bali',
    'thai samut khoi folding book','parabaik folding book burma',
    'vietnamese woodblock print dong ho','dong ho folk print',
    'bencharong porcelain','sawankhalok ceramic','thai nielloware',
  ],
  latin_american_folk_magic: [
    'curanderismo healing ritual','brujería latin american','santero ritual',
    'folk catholicism altar','retablo votive','ex-voto folk art',
    'guatemalan costumbre ritual','andean folk ritual','mexican folk magic',
    'mal de ojo','limpias ritual','peruvian curandero',
  ],
  afro_brazilian: [
    'candomblé orixá','umbanda spirit ritual','quimbanda exu ritual',
    'batuque ceremony','xangô ritual','afro-brasileiro ritual',
    'terreiro ceremony','candomblé axé','umbanda altar',
    'mina ceremony maranhão','afro-brazilian sacred art',
  ],
  caribbean_spirit: [
    'haitian vodou ceremony','vodou lwa spirit','vodou vévé symbol',
    'santería orisha altar','cuban lucumí ceremony','louisiana voodoo ritual',
    'abakuá íremes ceremony','winti suriname ceremony','gaga dominican ritual',
    'arará ceremony cuba','diaspora spirit traditions',
  ],

  // ── Consolidated alchemy / grimoires ────────────────────────────────────
  alchemy_world: [
    'chinese alchemy neidan','daoist alchemy','indian alchemy rasayana',
    'islamic alchemy jabir','byzantine alchemy','arabic alchemical manuscript',
    'spagyric art','rasa shastra','sufi alchemy','taoist inner alchemy',
  ],
  grimoires: [
    'grimoire magical text','grand grimoire ritual','grimorium verum',
    'black pullet talisman','red dragon grimoire','key of solomon manuscript',
    'lesser key solomon','sworn book honorius','picatrix manuscript',
    'magical book illustration','book of shadows','magical cipher manuscript',
  ],

  // ── Consolidated Asian periods ───────────────────────────────────────────
  early_japanese: [
    'kofun period Japan','haniwa figure kofun','asuka period Japan',
    'nara period Japan','tenpyo sculpture','nara Buddhist art',
    'shoso-in treasure nara','nara emaki scroll','asuka Buddhist',
  ],
  three_kingdoms_korea: [
    'three kingdoms Korea','baekje bronze','goguryeo tomb painting',
    'gaya pottery culture','baekje gilt bronze','goguryeo mural',
    'koguryo ancient','paekche kingdom art','gaya iron culture',
  ],
  eurasian_steppe: [
    'khazar khanate art','pecheneg culture','cuman steppe culture',
    'siberian shamanism art','eurasian nomadic art','steppe khanate',
    'khazar silver jewellery','half-nomadic culture art',
    'pazyryk carpet','scythian gold','golden horde coin','kurgan burial',
    'deer stone','tagar culture','xiongnu ornament','sarmatian plaque',
    'nomadic horse harness','steppe belt plaque','batu khan miniature',
    'mongol siege','ilkhanid metalwork','crimean tatars steppe',
    'saka burial','ordos bronze','altai petroglyph','animal style art',
  ],

  // ── Consolidated Hebrew manuscripts ─────────────────────────────────────
  hebrew_manuscripts: [
    'hebrew manuscript illuminated','jewish prayer book manuscript',
    'siddur illuminated','machzor manuscript','mishneh torah illuminated',
    'zohar kabbalistic text','sefer raziel manuscript','sefer yetzirah diagram',
    'megillah scroll illustrated','jewish illustrated book',
  ],

  // ── Consolidated printmaking techniques ─────────────────────────────────
  printmaking_techniques: [
    'stipple engraving print','aquatint soft-ground','photo-etching process',
    'woodburytype photograph','collotype print','monotype print',
    'soft-ground etching print','photogravure historic','mezzotint technique',
  ],

  // ── Photography ──────────────────────────────────────────────────────────
  daguerreotype: [
    'daguerreotype portrait','daguerreotype photograph','calotype negative',
    'wet plate collodion','albumen print photograph','ambrotype portrait',
    'tintype portrait','salt print photograph','cyanotype photogram',
    'early photograph 19th century',
  ],
  pictorialist_photography: [
    'pictorialist photography','gum bichromate print','platinum print photograph',
    'Camera Work Stieglitz','Photo-Secession photography','autochromes photography',
    'pictorialism soft-focus','Alfred Stieglitz photograph','Edward Steichen photograph',
  ],
  ethnographic_photography: [
    'ethnographic photograph indigenous','anthropological photograph',
    'tribal portrait photograph','colonial native photograph',
    'native peoples photograph historical','indigenous culture photograph',
    'Edward Curtis photograph','expedition native photograph',
  ],
  documentary_photography: [
    'documentary photograph social','Farm Security Administration photograph',
    'Jacob Riis photograph','Dorothea Lange photograph','Lewis Hine photograph',
    'Depression era documentary','social realist photograph','Photo League',
  ],
  photomontage: [
    'photomontage collage','photogram rayograph','Man Ray photogram',
    'Hannah Höch photomontage','Moholy-Nagy photogram','John Heartfield',
    'experimental photograph Dada','Surrealist photograph','solarization photograph',
  ],

  // ── Portraiture & Landscape ──────────────────────────────────────────────
  historical_portraiture: [
    'portrait painting history','society portrait oil','bust portrait painting',
    'half-length portrait','three-quarter portrait painting','court portrait painting',
    'donor portrait','portrait engraving historic',
  ],
  royal_portraiture: [
    'royal portrait painting','king portrait','queen portrait historic',
    'dynastic portrait','coronation portrait','sovereign portrait',
    'aristocratic portrait painting','nobleman portrait','empress portrait',
  ],
  miniature_portrait: [
    'portrait miniature ivory','portrait miniature enamel',
    'miniature portrait watercolour','limning miniature portrait',
    'portrait miniature locket','Nicholas Hilliard miniature',
    'Isaac Oliver miniature','portrait miniature case',
  ],
  landscape_painting: [
    'landscape painting oil','pastoral landscape','romantic landscape painting',
    'mountain landscape painting','river landscape painting','sublime landscape',
    'landscape watercolour','Dutch landscape painting',
  ],
  veduta: [
    'veduta city view','topographical view engraving','panoramic city view',
    'townscape painting','cityscape historic','capriccio architectural fantasy',
    'Canaletto veduta','Piranesi view','Guardi veduta',
  ],
  garden_illustration: [
    'garden design engraving','pleasure garden illustration','formal garden print',
    'botanical garden historic','landscape garden design','parterre garden plan',
    'jardin anglais design','Versailles garden engraving',
  ],
  dutch_golden_age: [
    'Dutch Golden Age painting','Dutch still life','Dutch genre painting',
    'Dutch interior painting','Dutch flower painting','Delft painting',
    'Holland painting 17th century','vanitas Dutch painting',
  ],
  flemish_baroque: [
    'Flemish baroque painting','Rubens painting','Van Dyck painting',
    'Antwerp school painting','Flemish altarpiece','Jordaens painting',
    'Flemish religious painting','Teniers painting',
  ],

  // ── Architecture & Decorative Arts ──────────────────────────────────────
  architectural_drawing: [
    'architectural drawing','architectural design engraving','building elevation drawing',
    'architectural fantasy capriccio','floor plan historic','architectural print',
    'Piranesi architectural','Palladio architecture',
  ],
  ceramics_pottery: [
    'ceramic vessel decorated','maiolica pottery','faience earthenware',
    'stoneware vessel','porcelain decoration historic','tin-glazed earthenware',
    'delftware ceramic','lustre ware','slipware pottery',
  ],
  metalwork_goldsmithing: [
    'goldsmith work historic','repoussé metalwork','chased silver vessel',
    'enamel metalwork historic','bronze casting art','gilt metalwork',
    'silversmith work','medieval metalwork','filigree goldwork',
  ],
  islamic_architecture: [
    'mosque architecture interior','minaret architecture','muqarnas stalactite vault',
    'arabesque architectural decoration','madrasa facade','iwan architecture',
    'Islamic geometric ornament architecture','mihrab decoration',
  ],
  art_nouveau_architecture: [
    'Art Nouveau architecture','Jugendstil building','Hector Guimard architecture',
    'Victor Horta building','Gaudi architecture','Secessionist building Vienna',
    'ornamental façade Art Nouveau','Art Nouveau ironwork',
  ],

  // ── Caricature & Satire ──────────────────────────────────────────────────
  political_caricature: [
    'political caricature print','satirical print politics','caricature engraving',
    'political satire illustration','pamphlet satire print','lampoon print',
    'Gillray caricature','Daumier political satire',
  ],
  social_caricature: [
    'social caricature illustration','comic illustration history','Punch magazine illustration',
    'humorous illustration Victorian','genre caricature print','satirical drawing social',
    'Cruikshank illustration','Leech Punch illustration',
  ],
  fairy_tale_illustration: [
    'fairy tale illustration','folk tale illustration','Grimm brothers illustration',
    'Hans Christian Andersen illustration','Arthur Rackham illustration',
    'Edmund Dulac fairy tale','Kay Nielsen illustration','fairy story engraving',
  ],
  childrens_book_illustration: [
    'children book illustration Victorian','Walter Crane illustration',
    'Kate Greenaway illustration','Randolph Caldecott illustration',
    'nursery rhyme illustration','picture book Victorian','toy book illustration',
    'Beatrix Potter illustration',
  ],

  // ── Fashion & Costume ────────────────────────────────────────────────────
  historical_fashion: [
    'fashion plate illustration','costume plate engraving','mode illustration history',
    'fashion plate Regency','crinoline fashion illustration','Victorian fashion plate',
    "Journal des Dames fashion",'Gallery of Fashion aquatint',
  ],
  traditional_dress: [
    'traditional costume illustration','folk costume ethnographic','ethnic dress historic',
    'ceremonial dress regional','national costume print','folk dress illustration',
    'peasant dress historic','regional costume engraving',
  ],
  theatrical_costume: [
    'theatrical costume design','masquerade costume','commedia dell arte costume',
    'ballet costume design historic','opera costume illustration','carnival mask',
    'Harlequin commedia','masquerade ball print',
  ],

  // ── War & Military ───────────────────────────────────────────────────────
  medieval_military: [
    'medieval tournament jousting','knight tournament illuminated','medieval battle illustration',
    'jousting knight print','chivalric tournament art','medieval siege warfare',
    'armour knight illustration','tournament tilt',
  ],
  napoleonic_art: [
    'battle scene painting historic','Napoleonic battle painting',
    'military painting 18th century','Waterloo battle painting',
    'battle of Trafalgar art','Wellington battle scene',
    'military history painting','battle of Austerlitz',
  ],
  war_propaganda: [
    'war poster WWI','recruitment poster wartime','propaganda poster World War',
    'WWI poster illustration','wartime propaganda print',
    'buy war bonds poster','liberty bond poster','enemy poster wartime',
  ],

  // ── African Kingdoms ─────────────────────────────────────────────────────
  benin_kingdom: [
    'Benin bronze plaque','Benin Kingdom art','Oba Benin bronze',
    'Benin court art ivory','Benin bronze head','Benin brass casting',
    'Bini Benin art','Benin Kingdom Nigeria',
  ],
  yoruba_art: [
    'Yoruba sculpture Nigeria','Yoruba sacred art','Ifá divination board',
    'gelede mask Yoruba','Yoruba bronze casting','Epa headdress Yoruba',
    'Yoruba shrine figure','ògún Yoruba deity','Oshun Yoruba',
  ],
  kongo_kingdom: [
    'Kongo nkisi figure','minkisi Kongo art','Kongo Kingdom sculpture',
    'Kongo power object','nkisi nkondi nail figure','Kongo textile art',
    'Loango coast art','Kongo sacred figure',
  ],
  asante_akan: [
    'Asante gold weight','Akan goldweight','Asante kente cloth',
    'Akan goldwork jewelry','Asante royal stool','Asante umbrella art',
    'Ashanti goldweight','Akan bronze casting','Asante sword ornament',
  ],

  // ── Islamic Sub-traditions ───────────────────────────────────────────────
  ottoman_art: [
    'Ottoman miniature painting','Ottoman calligraphy','Iznik pottery tile',
    'Ottoman manuscript illumination','Ottoman textile brocade',
    'Topkapi palace art','Ottoman binding decoration','Ottoman saz style',
  ],
  safavid_art: [
    'Safavid miniature painting','Persian miniature painting',
    'Safavid manuscript illuminated','Persian court painting Safavid',
    'Safavid carpet design','Tabriz school painting','Behzad miniature',
    'Persian book painting Safavid',
  ],
  andalusian_moorish: [
    'Alhambra ornament','Moorish architecture decoration','Al-Andalus art',
    'Mudéjar ornament','Nasrid art Granada','Andalusian geometric tile',
    'Islamic Spain art','arabesque Andalusian',
  ],
  mamluk_art: [
    'Mamluk manuscript illuminated','Mamluk metalwork inlaid',
    'Mamluk Quran manuscript','Mamluk blazon heraldry',
    'Mamluk glass enamel','Mamluk carpet fragment','Mamluk art Egypt Syria',
  ],

  // ── Travel & Exploration ─────────────────────────────────────────────────
  voyage_illustration: [
    'voyage illustration engraving','expedition natural history illustration',
    'Cook voyage illustration','Banks expedition botanical',
    'Pacific voyage illustration','Beagle expedition illustration',
    'Humboldt expedition drawing','La Pérouse voyage',
  ],
  ethnographic_illustration: [
    // Named artists — short enough to actually match archive records
    'George Catlin','Karl Bodmer','Albert Eckhout',
    'Theodor de Bry','John White watercolor','Jacques le Moyne',
    'Paul Kane First Nations','Seth Eastman Sioux',
    'Sydney Parkinson illustration','Georg Forster Cook voyage',
    'William Hodges Pacific','Grasset de Saint-Sauveur',
    'Racinet costume peoples','Julius Ferrario costume',
    'Hans Staden Brazil','Jean de Léry Tupinambá',
    // Broad subject anchors
    'indigenous peoples engraving','native peoples illustration',
    'peoples of the world costume','tribal peoples watercolor',
    'ethnographic illustration peoples','native american portrait painting',
    'First Nations portrait','Pacific islander engraving',
    'African peoples illustration','Aboriginal peoples drawing',
    'expedition peoples illustration','ethnology illustration',
    'Indians of North America painting','costume of nations illustration',
    'Taino Arawak engraving','Torres Strait Islander drawing',
    'Sami Lapp costume plate','Frederick Catherwood Maya',
    'Jean-Baptiste Debret Brazil customs','Maria Merian Surinam',
    'manners and customs savage nations','tribes of North America lithograph',
    'ethnological atlas illustration','pictorial ethnography peoples',
  ],
  colonial_imagery: [
    'colonial imagery illustration','imperial print empire',
    'empire illustration historic','colonial photograph Africa',
    'orientalist photography','colonial encounter engraving',
    'British Empire illustration','missionary illustration',
  ],
  orientalist_art: [
    'orientalist painting','Orientalism art','Middle East painting romantic',
    'Jean-Léon Gérôme painting','Frederick Arthur Bridgman',
    'Delacroix orientalist','harem painting orientalist',
    'Eastern bazaar painting','Cairo scene orientalist',
  ],
};

Object.assign(ANCHOR_OVERRIDES, {
  // ── Fix false-positive prone themes ────────────────────────────────────────
  bactrian: [
    'bactrian gold oxus treasure','tillya tepe bactrian jewelry',
    'ai khanoum greek bactrian','bactrian bronze figurine',
    'greco-bactrian coin portrait','bactrian princess sculpture',
    'gandhara schist relief','gandharan buddhist sculpture',
    'oxus treasure persian gold','bactrian archaeological',
  ],
  cosmological_diagrams: [
    'mappa mundi medieval map','ptolemaic universe diagram',
    'jain loka cosmological diagram','buddhist bhavachakra wheel',
    'mount meru diagram illustration','beatus world map medieval',
    'macrocosm microcosm diagram','armillary sphere illustration',
    'celestial sphere diagram manuscript','aztec cosmogram diagram',
    'alchemical cosmos illustration','atlas coelestis star map',
    'hereford mappa mundi','nine worlds norse diagram',
  ],

  norse_mythology: [
    'odin norse painting','thor norse myth','valhalla painting','ragnarok illustration',
    'yggdrasil world tree','viking mythology','norse god illustration','valkyrie painting',
    'loki mythology','asgard painting','freya norse','norse myth engraving',
  ],
  celtic_mythology: [
    'arthurian legend painting','grail quest illustration','merlin wizard painting',
    'celtic mythology illustration','cuchulainn hero','lady of the lake painting',
    'king arthur painting','tuatha de danann','mabinogion illustration','celtic legend',
    'guinevere painting','percival grail','celtic hero myth',
  ],
  egyptian_mythology: [
    'osiris egyptian mythology','isis egyptian goddess painting','ra sun god egypt',
    'horus falcon egypt','anubis weighing heart','book of the dead illustration',
    'egyptian afterlife painting','thoth ibis god','hathor goddess egypt',
    'seth egyptian god','egyptian creation myth','nut sky goddess egypt',
  ],
  mesopotamian_mythology: [
    'gilgamesh epic illustration','sumerian mythology','babylonian creation myth',
    'tiamat dragon babylonian','inanna descent underworld','marduk babylonian god',
    'enkidu gilgamesh','ishtar gate relief','sumerian deity cylinder seal',
    'akkadian mythology relief','assyrian winged bull lamassu','anzu bird mesopotamian',
  ],
  hindu_mythology: [
    'ramayana painting illustration','mahabharata manuscript painting','vishnu avatar painting',
    'shiva cosmic dance nataraja','krishna mythology painting','durga slaying mahisha',
    'hanuman ramayana illustration','brahma creation hinduism','lakshmi lotus painting',
    'ganesh mythology painting','kali goddess painting','rama sita illustration',
  ],
  japanese_mythology: [
    'amaterasu sun goddess japan','japanese yokai illustration','oni demon japanese woodblock',
    'tengu japanese mythology','kitsune fox spirit japanese','susanoo storm god japan',
    'izanami izanagi myth','toriyama sekien yokai','hokusai mythology','kuniyoshi demon',
    'japanese dragon mythology','ghost spirit japanese woodblock',
  ],
  chinese_mythology: [
    'journey to the west illustration','sun wukong monkey king painting','eight immortals chinese',
    'dragon chinese mythology painting','nu wa creation myth china','chinese immortal painting',
    'pangu creation myth china','jade emperor chinese mythology','xi wang mu queen heaven',
    'nezha mythology china','dragon king chinese painting','chang e moon goddess',
  ],
  slavic_mythology: [
    'baba yaga illustration russian','ivan bilibin illustration','firebird russian folklore',
    'slavic mythology painting','koschei deathless illustration','russian fairy tale painting',
    'rusalka painting slavic','perun slavic god','leshy forest spirit','firebird bilibin',
    'vasilisa beautiful illustration','slavic folk hero painting',
  ],
  mesoamerican_mythology: [
    'quetzalcoatl feathered serpent aztec','tezcatlipoca aztec god','aztec mythology painting',
    'popol vuh hero twins','mayan creation myth illustration','huitzilopotchli sun god aztec',
    'aztec cosmology diagram','tlaloc rain god aztec','mayan mythology codex',
    'aztec calendar stone sun','coatlicue goddess aztec','xipe totec aztec deity',
  ],
  african_mythology: [
    'anansi spider trickster','yoruba orisha mythology','oya goddess yoruba',
    'san bushman mythology painting','shango thunder yoruba','ogun iron deity yoruba',
    'eshu elegba crossroads','west african creation myth','dogon creation myth',
    'anansi folk tale illustration','african mythology illustration','akan mythology gold',
  ],
  faerie_art: [
    'fairy painting victorian','richard dadd fairy painting','fairy ring painting',
    'arthur rackham fairy illustration','fairy midsummer dream painting','elf fairy illustration',
    'john anster fitzgerald fairy','faerie enchantment painting','titania oberon fairy',
    'richard doyle fairy illustration','fairy tale enchanted forest','cottingley fairies photograph',
  ],
  underworld_mythology: [
    'dante inferno dore engraving','orpheus eurydice painting','charon boat underworld',
    'hades persephone painting','osiris judgment dead','book of dead papyrus',
    'descent underworld painting','psychopomp guide dead','dante purgatorio illustration',
    'aztec mictlan underworld','norse hel underworld','dante paradise illustration',
  ],
  great_goddess: [
    'venus goddess ancient painting','isis goddess ancient','cybele great mother',
    'ishtar goddess mesopotamian','demeter goddess painting','aphrodite goddess painting',
    'kali goddess painting','lakshmi lotus goddess','sheela na gig celtic',
    'paleolithic venus figurine','mother goddess ancient','great mother goddess',
  ],
  hero_journey: [
    'hercules labours painting','perseus slaying medusa','theseus minotaur painting',
    'jason golden fleece painting','odysseus painting greek','bellerophon pegasus',
    'siegfried dragon slaying','achilles painting greek','saint george dragon',
    'hero battle monster painting','labours hercules series','gilgamesh hero ancient',
  ],
  dragon_serpent: [
    'dragon painting medieval','saint george dragon painting','chinese dragon painting',
    'dragon slayer illustration','serpent garden eden','ouroboros serpent symbol',
    'Norse dragon fafnir','leviathan biblical sea monster','draco medieval manuscript',
    'naga serpent deity','japanese dragon painting','dragon manuscript illuminated',
  ],
  tree_of_life: [
    'yggdrasil world tree norse','kabbalistic tree of life','bodhi tree buddhist painting',
    'arbor philosophica alchemical','tree of life medieval illuminated','cosmological tree painting',
    'tree cosmos shamanic','axis mundi sacred tree','world tree mythology',
    'tree of knowledge eden','mesoamerican ceiba sacred tree','sufi garden paradise tree',
  ],
  sacred_geometry: [
    'sacred geometry diagram illustration','flower of life geometry','vesica piscis diagram',
    'platonic solids illustration','golden ratio fibonacci','islamic geometric pattern',
    'robert fludd geometric diagram','mandala sacred geometry','yantra geometric diagram',
    'metatrons cube sacred geometry','squaring the circle diagram','kepler planetary model',
  ],
  cosmological_diagrams: [
    'medieval mappa mundi map','jain cosmological diagram','buddhist three realms diagram',
    'hindu mount meru diagram','aztec cosmology five suns','egyptian cosmic diagram',
    'alchemical cosmological chart','ptolemaic universe diagram','copernican system diagram',
    'norse cosmology nine worlds','babylonian world map ancient','islamic cosmological diagram',
  ],
  sun_moon_art: [
    'apollo sun god painting','ra sun disk egypt','amaterasu sun goddess',
    'sol invictus roman sun','diana moon goddess painting','selene moon goddess greek',
    'aztec sun stone calendar','alchemical sol luna sun moon','solar deity illustration',
    'lunar goddess painting','sun worship ancient art','crescent moon islamic art',
  ],
  paradise_garden: [
    'garden of eden painting','adam eve paradise painting','persian garden chahar bagh',
    'islamic paradise jannat painting','hortus conclusus medieval garden','elysian fields painting',
    'pure land buddhist painting','japanese paradise garden painting',
    'garden hesperides painting','garden earthly delights bosch',
    'paradise manuscript illuminated','eden expulsion painting',
  ],
  apocalypse_eschatology: [
    'albrecht durer apocalypse woodcut','four horsemen apocalypse painting','revelation beast illustration',
    'last judgment fresco painting','durer four riders woodcut','revelation manuscript illuminated',
    'norse ragnarok illustration','aztec five suns myth','judgement day painting',
    'dies irae illuminated manuscript','beatus apocalypse manuscript','apocalypse illuminated medieval',
  ],
  labyrinth_symbolism: [
    'labyrinth medieval cathedral floor','cretan labyrinth minotaur','maze garden topiary',
    'chartres labyrinth floor pattern','theseus ariadne labyrinth','labyrinth mosaic ancient',
    'maze print illustration','labyrinth emblem book','labyrinth manuscript illuminated',
    'troy town maze carving','julian bower labyrinth turf','egyptian labyrinth ancient',
  ],
  seven_deadly_sins: [
    'seven deadly sins bosch painting','seven sins bruegel illustration','hieronymus bosch sins',
    'deadly sins personification medieval','pride personification painting','luxuria sin painting',
    'avarice personification illustration','sloth sin painting','gluttony sin painting',
    'envy wrath painting personification','seven virtues vices medieval','virtue vice allegory',
  ],
  amazonian_expanded: [
    'yanomami shaman feather headdress','kayapo body paint ceremony','xingu indigenous ritual',
    'shipibo kené textile pattern','ashaninka bark painting amazon','ticuna amazon mask',
    'amazon basin indigenous art','rio negro amazon culture',
  ],
  baroque_expanded: [
    'caravaggio chiaroscuro painting','bernini baroque sculpture','rubens baroque altarpiece',
    'borromini baroque architecture','velázquez court portrait baroque','baccio del verrocchio baroque',
    'baroque ceiling fresco quadratura','counter reformation art baroque',
  ],
  central_african_expanded: [
    'songye kifwebe mask','kuba raphia textile congo','luba bowl female figure',
    'kuba ndop royal portrait','luba memory board lukasa','tetela mask congo',
  ],
  melanesian_expanded: [
    'sepik river spirit figure','malangan funerary mask new ireland','asmat shield design',
    'massim kula canoe ornament','papuan gulf gope board','vanuatu grade society mask',
  ],
  mesoamerican_expanded: [
    'mixtec codex style painting','zapotec urn burial monte alban','teotihuacan mask ceramic',
    'maya stela relief classic','aztec featherwork shield','huastec smiling figure sculpture',
  ],
  polynesian_expanded: [
    'polynesian tapa barkcloth ngatu','maori meeting house carving','hawaiian feather cloak ahu ula',
    'marquesas tiki umu sculpture','tongan fine mat ie toga','rapa nui moai wood carving',
  ],
});

module.exports = { ANCHOR_OVERRIDES };
