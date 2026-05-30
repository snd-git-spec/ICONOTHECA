'use strict';
/**
 * Extracted from build-themes.js — edit here or re-run scripts/extract-build-themes-parts.js
 */
const MUST_MATCH_OVERRIDES = {
  // ── New mythology themes ──────────────────────────────────────────────────
  norse_mythology: [
    'norse','viking','odin','thor','loki','frigg','freya','valkyrie','valhalla',
    'ragnarok','yggdrasil','asgard','midgard','bifrost','mjolnir','wotan','woden',
    'sigurd','siegfried','nibelung','fafnir','volsung','eddas','poetic edda',
    'prose edda','skald','runes runic','norns','fenrir','jormungandr','hela',
    'baldur','tyr','njord','vanir','aesir','einherjar','bifrost','dvergr','jotun',
    'muspelheim','niflheim','gimle','ragnaroek','brynhild','gudrun','gunnar',
    'germanic myth','teutonic myth','norse legend','nordic mythology',
  ],
  celtic_mythology: [
    'celtic','arthurian','merlin','excalibur','grail','arthur','guinevere',
    'lancelot','percival','gawain','tristan','isolde','camelot','avalon',
    'cuchulainn','cú chulainn','tuatha de danann','dagda','morrigan','lugh',
    'brigid','bran','mabinogion','gwydion','arianrhod','pryderi','rhiannon',
    'celtic myth','irish myth','welsh myth','druid','bard','cernunnos',
    'otherworld celtic','tír na nóg','danu mother','ogham','fairy mound síde',
    'lady of the lake','holy grail quest','round table','sword stone',
  ],
  egyptian_mythology: [
    'osiris','isis','ra','horus','anubis','thoth','hathor','seth','nut','geb',
    'nephthys','atum','ptah','sekhmet','bastet','sobek','khnum','neith','selket',
    'maat','bes','taweret','khepri','shu','tefnut','apophis','wadjet','nekhbet',
    'book of the dead','amduat','weighing heart','duat underworld','field reeds',
    'egypti myth','egyptian deity','egyptian god','egypti goddess',
    'pharaoh deity','pyramid text','coffin text','solar barque',
  ],
  mesopotamian_mythology: [
    'gilgamesh','enkidu','ishtar','inanna','marduk','tiamat','enlil','enki',
    'ea','anu','ninhursag','nanna','sin moon','utu shamash','ereshkigal',
    'nergal','ningal','dumuzi','anzu bird','kur underworld','apsu',
    'sumerian myth','babylonian myth','akkadian myth','assyrian myth',
    'descent underworld','flood myth babylonian','creation myth enuma elish',
    'lamassu','ziggurat','cylinder seal deity','mesopotamian religion',
  ],
  hindu_mythology: [
    'ramayana','mahabharata','vishnu avatar','shiva nataraja','krishna','radha',
    'durga','kali goddess','ganesh','brahma creator','saraswati','parvati',
    'lakshmi','hanuman','rama','sita','arjuna','indra','varuna','agni',
    'yama death','kubera wealth','karttikeya','narasimha','vamana','parasurama',
    'kurma avatar','matsya avatar','kalki avatar','churning ocean myth',
    'puranic','vedic myth','hindu epic','bhagavata purana','ramayana illustration',
  ],
  japanese_mythology: [
    'amaterasu','susanoo','izanagi','izanami','tsukuyomi','inari','benzaiten',
    'ebisu','daikoku','bishamonten','hotei','fukurokuju','jurojin','kijin',
    'tengu','kappa','kitsune','oni demon','raijin thunder','fujin wind',
    'ryujin dragon','urashima taro','momotaro','yokai','ghost yurei','hyakumonogatari',
    'japanese myth','shinto deity','kami japan','folklore japan','legend japan',
    'toriyama sekien','nihon shoki','kojiki','japanese spirit',
  ],
  chinese_mythology: [
    'sun wukong','journey west','eight immortals','jade emperor','guanyin','chang e',
    'hou yi','nu wa','pangu','yellow emperor','dragon king','erlang shen',
    'nezha','guan yu','zhong kui','eight trigrams bagua','taoist immortal',
    'dragon chinese','phoenix fenghuang','qilin unicorn','chinese deity',
    'chinese myth','chinese legend','chinese folk tale','taoism deity',
    'xi wang mu','white tiger azure dragon','vermilion bird','black tortoise',
  ],
  // Slavic (Antiquity · Myth & Early Art): omit bare russia/ukraine/poland — they match Prussia, FSA farm photos,
  // Getty mis-tags, and unrelated geography; recall stays on slavic, folklore, archaeology phrases.
  // Avoid bare "bylina"/"rusalka" — substring-match airport placenames (Bylina), ballet costumes ("Rusalka"), etc.
  slavic: [
    'slavic','baba yaga','koschei','firebird','leshy','rusalka spirit','rusalka folk','domovoi','perun','veles','mokosh',
    'slavic folk','bilibin','slavic mythology','ivan bilibin','vasnetsov','vrubel','slavic embroidery',
    'vyshyvanka','pysanka','slavic ornament','slavic fairy tale','firebird painting','boyar',
    'russian folk art','lubok print','russian icon old','eastern europe folk',
    'zhar ptitsa','ivan tsarevich','bylina epic','bogatyr','lesnik','svantevit','svetovit','arkona',
    'archaeological find slavic','early slavic','slavic pottery','prague type','west slavic','east slavic',
    'radzivil','radziwiłł','kievan rus','kyivan rus',
  ],
  slavic_mythology: [
    'baba yaga','koschei','firebird','vasilisa','perun','veles','morozko',
    'leshy','rusalka spirit','rusalka folk','domovoi','kikimora','zhar ptitsa','ivan tsarevich',
    'snegurochka','slavic myth','russian myth','slavic folk','east european myth',
    'simargl','mokosh','dazbog','stribog','svarog','slavic deity','bylina epic',
    'ivan bilibin','russian folklore illustration','bilibin',
  ],
  mesoamerican_mythology: [
    'quetzalcoatl','tezcatlipoca','huitzilopochtli','tlaloc','coatlicue','xipe totec',
    'mictlantecuhtli','chalchiuhtlicue','ehecatl','coyolxauhqui','tonatiuh',
    'popol vuh','hero twins','hunahpu','xbalanque','itzamna','chac',
    'kukulkan','aztec deity','mayan deity','aztec myth','maya myth',
    'aztec calendar','aztec sun stone','tonalpohualli','aztec codex deity',
    'mesoamerican deity','aztec goddess','mayan god',
  ],
  african_mythology: [
    'anansi','oya','shango','ogun','eshu','elegba','obatala','yemoja',
    'orunmila','osun','esu trickster','sun spider anansi','nyame akan',
    'nzambi kongo','nana buluku dahomey','mawu lisa dahomey','olodumare yoruba',
    'dogon creation','amma dogon','nommo dogon','san bushman myth',
    'mantis san mythology','yoruba myth','akan myth','west african myth',
    'zulu myth','bantu creation','african deity','african spirit mythology',
  ],
  faerie_art: [
    'fairy','faerie','fairies','elf elves','pixie','sprite','brownie','gnome',
    'titania','oberon','puck','ariel','midsummer night dream fairy',
    'richard dadd','fitzgerald fairy','rackham fairy','dulac fairy','doyle fairy',
    'fairy ring','enchanted forest','fairy tale illustration','fairy painting',
    'changeling fairy','fairy bower','cottingley','arthur rackham','tolkien',
    'cicely mary barker','flower fairy','fairy queen','seelie unseelie',
  ],

  // Surrealism (expanded): require genuine surrealist artist/technique/title signal.
  // Prevents library “text/diagram/leaflet” records from passing on bare “surrealism”.
  surrealism_expanded: [
    // Movement words (include French spellings but avoid letting these be the ONLY signal)
    'surrealist','surrealisme','surréalisme',
    // Core techniques
    'automatism','automatic writing','écriture automatique','ecriture automatique',
    'cadavre exquis','exquisite corpse','decalcomania','frottage','grattage',
    'photomontage','rayograph','solarization','readymade',
    // High-recall artists (surnames or distinctive full names)
    'dali','dalí','magritte','ernst','miró','miro','tanguy','masson','matta','brauner',
    'arp','giacometti','duchamp','picabia','man ray','oppenheim','bellmer',
    'tanning','carrington','varo','sage','toyen','fini','cahun','lee miller',
    'lam','wifredo','wilfredo','dominguez','domínguez','cornell','seligmann',
    'donati','medková','medkova','maria martins',
    // Iconic titles (small set, very discriminative)
    'persistence of memory','treachery of images','ceci n\'est pas une pipe',
    'breakfast in fur','déjeuner en fourrure','dejeuner en fourrure','burning giraffe'
  ],
  underworld_mythology: [
    'dante inferno','orpheus eurydice','hades persephone','charon river styx',
    'pluto underworld','osiris judgment','book of dead','psychopomp',
    'mictlan aztec underworld','hel norse','naraka buddhist','yama death',
    'elysium fields','tartarus','avernus','vergil aeneid underworld',
    'dante purgatorio','beatrice dante','virgil guide','dis inferno',
    'descent underworld','shade dead underworld','ferry dead','weighing souls',
    'dore dante','doré inferno','doré purgatorio',
  ],
  great_goddess: [
    'venus goddess','aphrodite goddess','isis great mother','cybele magna mater',
    'ishtar goddess','demeter persephone','diana artemis','hecate goddess',
    'kali goddess','durga goddess','lakshmi goddess','parvati goddess',
    'sheela na gig','mother goddess ancient','paleolithic venus','willendorf',
    'great goddess','earth mother','triple goddess','moon goddess',
    'fertility goddess','goddess statue ancient','woman goddess ancient',
  ],
  hero_journey: [
    'hercules','heracles','perseus','theseus','jason argonauts','odysseus',
    'bellerophon','achilles','aeneas','romulus','siegfried','sigurd',
    'cuchulainn','gilgamesh','sun wukong hero','arjuna hero','saint george',
    'labours hercules','slaying monster','hero monster','hero dragon',
    'hero quest','mythological hero','classical hero','heroic deed',
  ],
  dragon_serpent: [
    'dragon','serpent','wyvern','ouroboros','naga','lindworm','worm',
    'fafnir','jormungandr','leviathan','typhon','python','ladon',
    'quetzalcoatl serpent','feathered serpent','chinese dragon','japanese dragon',
    'dragon saint george','basilisk serpent','cockatrice','amphisbaena',
    'dragon medieval','dragon manuscript','dragon heraldry','dragon combat',
    'serpent garden','serpent devil','snake mythology',
  ],
  tree_of_life: [
    'yggdrasil','tree of life','etz chaim','bodhi tree','ashvattha',
    'world tree','axis mundi tree','cosmic tree','sacred tree','arbor philosophica',
    'tree knowledge','tree paradise','tree cosmology','ceiba sacred tree',
    'tree diagram kabbalistic','tree life manuscript','tree life illuminated',
    'tree roots branches cosmos','cosmic axis','center world',
  ],
  sacred_geometry: [
    'sacred geometry','flower of life','vesica piscis','platonic solid',
    'golden ratio','fibonacci spiral','metatron cube','mandala','yantra',
    'geometric diagram sacred','islamic geometric','squaring circle',
    'kepler platonic solid','tesseract hypercube','penrose tiling',
    'vitruvian man geometry','proportion divine','harmony sphere',
    'robert fludd cosmic','fludd sphere diagram','alchemical geometric',
  ],
  cosmological_diagrams: [
    'mappa mundi','world map medieval','cosmological diagram','world diagram','cosmology diagram',
    'ptolemaic universe','cosmology illustration','celestial sphere','celestial sphere diagram','cosmography',
    'mount meru diagram','buddhist cosmos','jain loka diagram',
    'norse cosmology','norse cosmology nine worlds','aztec cosmogram','five suns diagram','babylonian world','babylonian world map',
    'cosmic egg diagram','macrocosm microcosm','macrocosm diagram','alchemical cosmos',
    'orb sphere celestial','armillary sphere','orrery cosmos','orrery solar system',
    'bhavachakra wheel','three realms diagram','six realms diagram',
    'zodiac diagram wheel','celestial map chart','star map atlas','planisphere diagram',
    'cosmographia','atlas coelestis','harmonia cosmica',
    'de revolutionibus','almagest diagram','universe diagram',
  ],
  sun_moon_art: [
    'apollo sun','sol invictus','ra sun','amaterasu','inti sun',
    'helios sun god','diana moon','selene moon','luna goddess',
    'crescent moon','sun disk','sun worship','solar deity',
    'moon goddess painting','sol luna alchemy','sun moon symbol',
    'eclipse ancient art','solar god painting','moon worship',
  ],
  paradise_garden: [
    'garden of eden','paradise garden','hortus conclusus','garden hesperides',
    'elysian fields','pure land','jannat paradise','persian garden',
    'chahar bagh','paradise manuscript','garden delight','enclosed garden',
    'eden expulsion','adam eve garden','paradise lost','earthly paradise',
    'garden paradise painting','celestial garden','blessed garden',
  ],
  apocalypse_eschatology: [
    'apocalypse','revelation','last judgment','four horsemen','beast apocalypse',
    'antichrist','seven seals','seven trumpets','seven vials','ragnarok',
    'dies irae','final judgment','beatus','armageddon','end days',
    'doomsday','eschatology','second coming','judgment throne','apocalyptic',
    'kali yuga','frashokereti','doomsday book','apocalypse manuscript',
  ],
  labyrinth_symbolism: [
    'labyrinth','maze','minotaur','cretan labyrinth','theseus maze',
    'chartres labyrinth','cathedral maze floor','labyrinth mosaic',
    'labyrinth garden','maze topiary','labyrinth emblem','turf maze',
    'julian bower','troy town maze','labyrinth symbol','labyrinth medieval',
    'ariadne thread','daedalus maze','labyrinth ancient',
  ],
  seven_deadly_sins: [
    'deadly sins','seven sins','vices virtues','pride superbia','greed avarice',
    'gluttony gula','lust luxuria','sloth acedia','wrath ira','envy invidia',
    'seven virtues','prudence justice','temperance fortitude','faith hope charity',
    'sin personification','virtue personification','bosch seven sins',
    'bruegel vice','allegory sin','vice vice painting','deadly sin illustration',
  ],
  // ── Emblem Books — require actual emblem-book vocabulary, not generic "emblem" word ──
  emblem: [
    'emblem book','emblema','alciato','alciati','emblematum','emblemes',
    'impresa device','symbolic image motto','picta poesis','motto verse image',
    'symbolum','emblematic engraving','hieroglyph device','emblem motto',
    'ripa iconologia','wither emblemes','whitney choice emblemes',
    'quarles emblems','peacham minerva','thesaurus emblem',
    'camilli imprese','giarda icons symbolicae','paradin devises',
    'symeon emblem','farlie lychnocausia','emblem literature',
    'illustrated motto','prose picture poem','symbolic device',
  ],

  // ── Byzantine — require Byzantine/Orthodox/icon vocabulary ──────────────────
  byzantine: [
    'byzantine','orthodox icon','mosaic byzantine','pantocrator','theotokos',
    'icon gold ground','iconostasis','mandylion','acheiropoietos',
    'hagia sophia','byzantine manuscript','evangelion illuminated',
    'byzantine enamel cloisonné','typikon manuscript','menologion',
    'byzantine fresco','chora church mosaic','ravenna mosaic',
    'byzantine ivory carving','byzantine gold jewelry','constantinople art',
    'eastern church','coptic icon','syriac gospel','armenian illuminated',
  ],

  // ── Bactrian — require genuine Bactrian/Gandharan cultural terms ─────────────
  bactrian: [
    'bactrian','gandharan','bactria','bactriane','bactriana','greek bactrian','bactrian gold',
    'bactrian bronze','bactrian ivory','oxus treasure','ai khanoum','tillya tepe',
    'bactrian princess','bactrian figurine','bactrian culture','bactrian art','bactrian archaeological',
    'greco-bactrian','gandhara sculpture','gandhara relief',
    'kushan bactrian','hellenic bactrian','central asian ancient',
    'afghanistan ancient art','sogdian silk','silk road ancient',
  ],

  // ── Apocalypse — require actual eschatological/revelation vocabulary ──────────
  apocalypse: [
    'apocalypse','revelation','four horsemen','horsemen','last judgment','antichrist',
    'apocalyptic vision','apocalyptic','end of world','angel trumpet revelation',
    'beast revelation','beast','whore babylon','whore of babylon','armageddon','day judgment',
    'seven seals','seven trumpets','seven vials','dies irae',
    'ragnarok','beatus','apocalypse manuscript','illuminated revelation',
    'horsemen death famine war','new jerusalem','second coming',
    'final judgment','great tribulation','biblical prophecy vision',
    'doomsday scene','damned souls','hell fire','dragon revelation',
    'doré inferno','dante inferno','dante paradise',
  ],

  // ── kabbalah (keep existing)
  kabbalah: [
    // Core kabbalistic terms — include all spelling variants used in historical sources
    'kabbal','kabbalist','kabbalistic','sephiroth','sefirot','sefirah','zohar',
    'merkabah','sefer yetzirah','qliphoth','kamea','ain soph','shekhinah','golem',
    'gematria','tetragrammaton','ten sefirot','tzimtzum','hekhalot','lurianic',
    'abulafia','tree of life','etz chaim','notariqon','qliphoth','olamot',
    // Old Latin / German / variant spellings used in historical European texts
    'cabala','cabbala','cabalah','qabalah','qabbalah','qabal',
    'cabalist','cabalistic','kabbala denudata',
    // Jewish mystical manuscript & religious art terms (broader inclusion)
    'jewish mysticism','jewish esoteric','hebrew mystical','jewish magic',
    'hebrew amulet','shiviti','hamsa','jewish illuminated','hebrew manuscript',
    'jewish manuscript','illuminated haggadah','haggadah','siddur illuminated',
    'mishkan','piyyut','jewish folk art','synagogue art','jewish ceremonial',
    'star of david','jewish prayer','hebrew script','torah scroll',
    'jewish bible','midrash','talmud illustration','jewish art',
    'mizrach','kiddush','passover','menorah','jewish ritual',
  ],

  theosophy: [
    // Core theosophical terms
    'theosoph','theosophical','blavatsky','thought forms','akashic',
    'astral plane','astral body','etheric double','kundalini','seven rays',
    'mahatma letters','root races','anthroposoph','steiner','eurythmy',
    'goetheanum','besant','leadbeater','madame blavatsky',
    // Spiritualism & occult revival — no bare "medium" (matches museum Medium: fields) or "esoteric" (too broad)
    'spiritualism','séance','seance','spirit medium','trance medium',
    'clairvoyant','clairvoyance',
    'spirit photography','ectoplasm','materialization','mesmerism',
    'swedenborg','spirit world','spirit contact','psychical research',
    // Key artists associated with theosophy / occult revival (omit bare "redon" — matches Odilon Redon)
    'gustave moreau','klint','hilma','khnopff','jan toorop','toorop',
    'schwabe','carlos schwabe','salon rose croix','rose croix',
    'peladan','sâr péladan','eliphas levi','levi occult',
    // Golden Dawn & Thelema
    'golden dawn','crowley','thelema','aleister','rider waite','waite tarot',
    // Broader occult revival — no bare "symbolist" (matches unrelated fin-de-siècle art)
    'occult revival','symbolism mystical','cipher manuscripts',
    'rosicrucian revival','esoteric christianity','neo-platonic mystical',
  ],

  divination: [
    'tarot','palmistry','chiromancy','geomancy','cartomancy','oracle',
    'divination','scrying','crystal ball','rune','prophecy','prophetic',
    'sibyl','soothsayer','augury','omen','sortilege','lenormand','minchiate',
    'sola busca','visconti','fortune','astrologer','soothsay','foretell',
    'playing card','tarot card','horoscope','numerology','tea leaf',
  ],
  witchcraft: [
    'witch','witchcraft','witch trial','sorcery','sorceress','sorcerer','magic spell',
    'sabbath','black mass','hex','curse','occult','conjure','conjuring',
    'necromancy','charm','folk magic','grimoire','maleficium','enchant',
    'warlock','cauldron','broomstick','devil compact','hexe','hexen','brujería','brujeria','strega',
  ],
  demonology: [
    'demon','devil','satan','lucifer','fallen angel','demonic','possession',
    'exorcism','hell','infernal','diabolical','baphomet','beelzebub',
    'mephistopheles','archfiend','succubus','incubus','occult demon',
    'grimoire','spirit conjure','evocation','demonology',
  ],
  ceremonial: [
    'grimoire','ritual magic','ceremonial','sigil','talisman','amulet',
    'key of solomon','enochian','magical circle','john dee','magic ritual',
    'solomonic','conjure spirit','pentacle','invocation','kabbalah magic',
    'occult diagram','magical manuscript','goetia',
  ],
  // ── Enochian Magic — must pass John Dee / Enochian instruments, not just the word "enochian" ──
  enochian: [
    'enochian','john dee','edward kelley',
    'monas hieroglyphica','sigillum dei','liber loagaeth',
    'dee obsidian','obsidian mirror dee','scrying mirror',
    'show stone','crystal ball dee','dee crystal',
    'dee spirit table','holy table dee','dee ashmolean',
    'sloane manuscript','cotton appendix',
    'angelic alphabet','angelic language',
    'dee kelley','dee monas',
    'golden dawn enochian','enochian watchtower','enochian aethyr',
    'crowley enochian','vision voice aethyrs',
  ],
  natural_magic: [
    'paracelsus','paracelsian','agrippa','occult philosophy','natural magic',
    'sympathetic magic','wonders nature','elemental spirit','hermetic',
    'alchemical','philosopher','magical herb','occult virtue','secret nature',
  ],
  monsters: [
    'monster','dragon','sea monster','beast','chimera','griffin','basilisk',
    'leviathan','serpent','wyvern','gargoyle','grotesque','manticore',
    'cyclops','hydra','gorgon','medusa','minotaur','fantastical creature',
    'mythical beast','demon beast','creature','scaly beast','winged beast',
  ],
  mythology: [
    'myth','mytholog','mythical','legend','hercules','zeus','jupiter','venus',
    'aphrodite','mars','apollo','diana','athena','poseidon','neptune',
    'bacchus','dionysus','orpheus','prometheus','medusa','odyssey','iliad',
    'trojan','ovid','metamorphos','pagan god','olympus','olympian',
  ],
  saints: [
    'saint','martyr','martyrdom','stigmata','ecstasy','miracle','hagiograph',
    'madonna','annunciation','nativity','crucifixion','resurrection',
    'ascension','assumption','apostle','evangelist','passion of christ',
    'virgin mary','holy family','reliquary','beatific vision',
  ],

  // ── Japanese period themes — fix bare period-name matching ──────────────────
  // Bare 'heian' matches Norwegian farm names; bare 'edo' matches aircraft floats;
  // bare 'nara' / 'kamakura' match unrelated items via substring.

  heian: [
    'heian period','heian court','heian japan','heian era',
    'yamato-e','heian buddhism','heian emaki','heian scroll',
    'fujiwara period','genji','kana heian',
    'engi shiki','konjaku monogatari',
  ],

  edo: [
    'edo period','tokugawa','ukiyo-e','rinpa','kano school',
    'nishiki-e','sharaku','hiroshige','hokusai','shunga',
    'edo japan','shogunate japan','kitagawa utamaro','edo jidai',
  ],

  nara: [
    'nara period','nara japan','nara buddhist','todai-ji',
    'tenpyo','nara jidai','shosoin','nara era','yakushi-ji',
    'nara imperial','horyu-ji','nara era japan',
  ],

  kamakura: [
    'kamakura period','kamakura japan','kamakura buddhist','zen kamakura',
    'kamakura shogunate','daibutsu kamakura','kamakura era',
    'kamakura sculpture','kamakura portrait art','rinzai zen',
  ],

  // ── Previously undefined themes — critical MUST_MATCH added ─────────────────
  // Without these, isRelevant returns true for everything.

  chinese: [
    // Core Taoist/sacred Chinese terms — specifically excludes generic 'chinese' alone.
    // "A Chinese butcher", "Chinese export porcelain for American market" must NOT pass.
    'taoist','daoist','taoism','daoism','laozi','zhuangzi',
    'jade emperor','eight immortals','three purities','three pure ones',
    'xian immortal','celestial master','zhengyi','shangqing',
    'daoist deity','taoist deity','eight trigrams','bagua',
    'yin yang cosmology','neidan','fengshui art','taoist ritual',
    'taoist heaven','peach of immortality','daoist mountain',
    'monkey king','journey to west','chinese mythology',
    'daoist immortal','guanyin','buddha chinese',
  ],

  islamic: [
    // Islamic art/manuscript: require explicit Islamic / manuscript / dynastic signals.
    // Prevent generic medical/European portraits or unrelated "Islam in Britain" documentary from passing.
    'islamic','islam','quran','koran','mushaf','hadith',
    'arabic calligraphy','calligraphy arabic','kufic','naskh','thuluth','maghribi',
    'persian miniature','ottoman','mamluk','safavid','timurid','seljuk','abbasid',
    'mihrab','minbar','arabesque','geometric pattern','girih',
    'illumination','illuminated manuscript','manuscript folio','scripture',
    'cairo mamluk','damascus','constantinople','istanbul',
  ],

  sufi: [
    // Sufi & Islamic mystical: require strong Sufi / tariqa / devotional signals.
    // Reject generic gravestones/cemeteries and unrelated architecture named "Rumi" etc.
    'sufi','tasawwuf','mystic islam','islamic mystic',
    'rumi','jalal al-din','mawlana','mevlana','shams tabrizi','tabrizi',
    'dervish','whirling dervish','sama',
    'mevlevi','naqshbandi','qadiri','chisht','shadhili','rifai',
    'wali','saint sufi','sufi saint','khanqah','tekke',
    'dhikr','zikr','zikr',
  ],

  hindu: [
    // Hindu art & iconography: require deity/epic/ritual/object signals.
    // Stops generic ethnography / tools / natural history items from leaking.
    'hindu','hinduism','shiva','vishnu','krishna','radha','rama','sita','hanuman',
    'ganesha','ganesh','durga','kali','lakshmi','saraswati','parvati','brahma',
    'nataraja','lingam','linga','murti','idol','devi','mahadeva',
    'ramayana','mahabharata','bhagavata','puran','purana',
    'puja','pooja','mandir','temple hindu','yantra','chakra',
    'jagannath','puri',
  ],

  lao: [
    // Must relate to Lao manuscripts/culture — NOT bare 'lao' alone.
    // "Fartyget Lao på Älven" (Swedish ship) must NOT pass.
    // "AIDS prevention advertisement from Laos" must NOT pass (poster, not manuscript).
    'lao manuscript','laotian manuscript','lao palm leaf',
    'lao buddhist text','lao sutra','lan xang','luang prabang',
    'lao ritual text','pha lak pha lam','lao cosmology',
    'lao poetry manuscript','lao wat','lao folktale',
    'laos manuscript','lao scripture','lao folding book',
    'lao mulberry paper','lao cosmological',
  ],

  khitai: [
    // Khitan / Liao dynasty — NOT bare 'liao' (appears in unrelated texts).
    // "architecture from Aux Environs de Lyon" must NOT pass via 'architecture'.
    'khitan','khitai','liao dynasty','liao empire',
    'khitan art','khitan bronze','yelü','inner mongolia liao',
    'liao buddhist','khitan scroll','balin','chifeng liao',
    'khitan tomb','liao cave','qidan','kitan',
    'liao pagoda art','khitan metalwork',
  ],

  gaya: [
    // Gaya Confederacy (Korean) — NOT Bodh Gaya (India) or bare 'gaya'.
    'gaya confederacy','gaya kingdom','gaya pottery','gaya tomb',
    'gaya iron','gimhae','daegaya','ara gaya','gaya culture',
    'gaya artifact','kaya confederation','kaya pottery',
    'iron age korea gaya','gaya horse trapping','gaya burial',
    'gaya crown','gaya metalwork','gaya jewelry',
  ],

  khotanese: [
    // Khotan / Khotanese — very specific Central Asian oasis city
    'khotan','khotanese','khotanese art','khotan oasis',
    'khotanese manuscript','saka khotan','khotan silk road',
    'khotan dunhuang','khotanese scroll','khotan painting',
    'khotan kingdom','hotan ancient art','khotanese textile',
  ],

  // ── African & Diasporic niche themes — bare single names cause collisions ──
  // 'koma' matches Japanese lacquer family Koma Kyuhaku / Koma Kansai
  // 'palo' matches Spanish word for tree/stick ("palo borracho", "palo-escrito")
  // 'valdivia' matches the plant species "Valdivia gayana" and Chilean region
  // 'tellem' compound with 'funerary'/'textile' fine since 'tellem' is unique
  // 'bangwa' compound with specific terms fine since 'bangwa' is quite unique

  koma: [
    // African Koma Culture (Ghana/Burkina Faso) — NOT Japanese Koma lacquer artists
    'koma culture','koma mound','koma terracotta','koma figurine',
    'koma burial','northern ghana terracotta','koma people',
    'koma ghana','koma faso','koma pottery','koma iron age',
  ],

  palo: [
    // Palo Mayombe / Palo Monte (Afro-Cuban religion) — NOT the Spanish word for tree
    // 'palo borracho', 'Dalbergia palo-escrito', 'Bar Rosa Palo' must NOT pass
    'palo mayombe','palo monte','palo religion','palo ritual',
    'palo nganga','prenda figure','nkisi malongo','palo ceremony',
    'palo stick religious','afro-cuban palo','palo initiation',
    'regla de palo','monte palo',
  ],

  valdivia: [
    // Valdivia culture (Ecuador, c.3500–1500 BCE) — NOT the plant Valdivia gayana
    // nor the Chilean city/province/region of Valdivia
    'valdivia culture','valdivia figurine','valdivia pottery',
    'valdivia vessel','valdivia ceramic','valdivia ecuador',
    'early andean','valdivia stone figure','valdivia people',
    'valdivia ancient','real alto site','preceramic valdivia',
  ],

  bangwa: [
    // Bangwa (Cameroon grassfields) — specific enough if bare 'bangwa' is required
    // but also add compound terms to help discovery
    'bangwa','bangwa figure','bangwa queen mother','bangwa mask',
    'bangwa funerary','bangwa kingdom','bangwa cameroon',
    'fontem kingdom','bangwa chief','bangwa art','bangwa warrior mask',
  ],

  tellem: [
    // Tellem (ancient cliff dwellers, Mali/Dogon region)
    'tellem','tellem figure','tellem textile','tellem mali',
    'tellem funerary','tellem wooden','tellem cliff','dogon precursor',
    'bandiagara tellem','tellem lobi','tellem artifact',
  ],

  // ── Niche religious communities — very specific proper nouns required ────────
  // 'book of' alone is dangerously generic (Book of Hours, Book of Kells, etc.)
  // 'smith' alone matches Smith & Wesson; 'shrine' alone matches any Japanese shrine.

  mormon: [
    'mormon','latter day saint','lds church','book of mormon','nauvoo',
    'brigham young','joseph smith jr','salt lake temple','arnold friberg',
    'pioneer utah','tabernacle choir','moroni angel','golden plates',
    'restoration gospel','three witnesses',
  ],

  druze: [
    'druze','druse','druze art','druze calligraphy','druze manuscript',
    'druze star','druze community','druze religion','druze culture',
    'jethro prophet','nabi shu','maqam druze','druze architecture',
    'jebel druze','druze belief','druze faith',
  ],

  // ── Folk / syncretic religion — require compound phrases or proper nouns ─────
  // Bare 'balkan' / 'brazilian' / 'filipino' match political content & generic
  // geographic items from those regions, so MUST_MATCH uses compound phrases.

  balkan_folk_magic: [
    // Require compound Balkan+folk context — NOT bare 'balkan' alone
    'balkan folk','slavic folk magic','south slavic','balkan folklore',
    'bulgarian folk','serbian folk','romanian folk','macedonian folk',
    // Specific Balkan folk magic creatures / practices / spirits
    'zmaj','kukeri','karakonjul','vukodlak','samodiva','talasam','rusalka',
    'hala','basme','bajalica','vestica','vrajitorie','striga','zduhac',
    'karakon','tenac','vampir','evil eye balkan','amulet balkan',
  ],

  brazilian_umbanda: [
    // Core Umbanda / Afro-Brazilian terms — highly specific, low false-positive risk
    'umbanda','candomble','candomblé','macumba','quimbanda','batuque',
    'orixas','orixa','exu','iemanja','ogum','oxum','xango','iansa','oxala',
    'terreiro','umbandista','kardecismo','spiritismo brasil',
    'afro-brazilian religion','afro-brazilian ritual',
    'caboclo spirit','preto velho','yoruba brazil',
  ],

  filipino_folk_catholicism: [
    // Must contain Filipino/Philippine specifics — NOT bare 'filipino' that matches
    // any Philippines-origin art (pottery, weaving, etc.) or generic Catholic content
    'filipin','philippine',
    // Specific Filipino folk Catholic / syncretic terms
    'santo nino','anting anting','babaylan','pasyon','pabasa','sinakulo',
    'anito','aswang','albularyo','mangkukulam','engkanto','diwata',
    'barong tagalog','simbang gabi','visayan folk','tagalog folk',
    'ilocos folk','cebuano folk','kapampangan folk','bisayan',
  ],

  // ── Church of Satan (LaVey 1966) — compounds only: bare 'baphomet'/'satanism' matched
  // Lévi prints + every medieval “Satan” in Christian art; bare 'church' matched IA theology.
  church_of_satan: [
    'anton lavey','lavey','laveyan','zeena lavey',
    'satanic bible','church of satan','nine satanic statements',
    'satanic mass','black mass satanic','satanic grotto',
    'order of the trapezoid','grotto master',
    'peter gilmore','magister gilmore','blanche barton',
    'diane hegarty','dianne hegarty',
    'black house san francisco','black house lavey',
    'sigil of baphomet','inverted pentagram','satanic witch',
    'jayne mansfield','walpurgisnacht satanic',
    'eliphas levi baphomet','lévi baphomet','goat of mendes',
  ],

  // ── Chaos Magic — no bare 'chaos'; only Austin Spare / chaos-specific terms ────
  chaos_magic: [
    'chaos magic','chaos magick','austin osman spare','austin spare',
    'sigil magic','egregore','liber null','peter carroll',
    'chaos sphere','eight arrows chaos','chaos gnosis',
  ],

  // ── Greek Folk Magic — no bare 'greek'; only folk-magic specific compound terms ─
  greek_folk_magic: [
    'greek folk magic','defixio','katadesmoi','greek curse tablet',
    'greek binding spell','greek magic papyri','voces magicae',
    'greek magical gem','greek amulet spell','greek necromancy',
    'greek hecate','pharmakeia','greek divination ritual',
  ],

  // ── Anthroposophy — no bare 'anthroposophy' alone; require Steiner compound terms
  anthroposophy: [
    'anthroposophy','anthroposophical','rudolf steiner','eurythmy',
    'goetheanum','waldorf steiner','biodynamic steiner',
    'steiner watercolour','steiner colour','steiner lecture',
  ],

  // ── Women Alchemists — was completely undefined; now requires alchemist+gender ──
  alchemy_women: [
    'woman alchemist','female alchemist','alchemist woman',
    'soror mystica','mary prophetissa','cleopatra alchemist',
    'women alchemist','alchemical women','isis alchemy goddess',
    'feminine alchemy','ostanes woman',
  ],

  // ── Finnish Noita / witchcraft_finnish — UI key is 'witchcraft_finnish' ───────────
  witchcraft_finnish: [
    'noita','tietäjä','kalevala','gallen-kallela',
    'vainamoinen','shamaani','loitsut','suomalainen noita',
    'finnish shamanism','noitarumpu','loitsulaulu',
    'finnish folk magic','kalevala art','finnish witch',
  ],

  // ── Hungarian Folk Magic — bare 'hungarian' matched political party posters ─────
  hungarian_folk_magic: [
    'táltos','táltosok','taltos','garabonciás','boszorkány','boszorkany','ráolvasás',
    'hungarian folk magic','hungarian shamanism','hungarian witch',
    'regös','ördöngösség','magyar varázsige',
    'hungarian evil eye','kalotaszeg folk','néphit',
    'magyar népi magic','hungarian talisman','magyar folk charm',
    'hungarian magical charm','hungarian folk spell',
  ],

  // ── Haitian Vodou — was completely undefined; requires vodou-specific terms ─────
  haitian_vodou_expanded: [
    'haitian vodou','vodou haiti','voodoo haiti','haitian voodoo',
    'haitian veve','loa spirit haiti','haitian houngan','haitian mambo',
    'drapo vodou','haitian ceremony','vodou flag','bokor haiti',
    'haitian sacred','vodou ritual',
  ],

  // ── Finnish Noita — was undefined; Finna furniture catalogues passing through ────
  finnish_noita: [
    'noita','kalevala witch','tietäjä','loitsu','karhunpeijaiset',
    'suomalainen noita','gallen-kallela kalevala','finnish shaman',
    'shamanistic finland','kalevala sorcery','noita suomalainen',
  ],

  // ── Art movement themes — missing MUST_MATCH or bare single words ────────────────

  color_field: [
    'color field painting','rothko','frankenthaler','morris louis','helen frankenthaler',
    'kenneth noland','barnett newman','washington color school','sam gilliam',
    'color field abstract','stain painting','jules olitski',
  ],

  land_art: [
    'land art','earthwork','spiral jetty','robert smithson',
    'walter de maria','andy goldsworthy','christo wrapped',
    'nancy holt','double negative heizer','double negative',
    'earth art','richard long walk','michael heizer',
  ],

  // Arts & Crafts: bare "arts" matched "fine arts", "liberal arts", exhibition copy, etc.
  arts_crafts: [
    'arts and crafts movement','arts & crafts','arts crafts movement',
    'william morris','morris & co','morris and co','morris co',
    'kelmscott press','kelmscott chaucer',
    'walter crane',
    'edward burne-jones','burne-jones','burne jones',
    'philip webb','philip speakman webb','speakman webb',
    'c. f. a. voysey','cfa voysey','charles voysey',
    'charles rennie mackintosh','mackintosh','glasgow style',
    'charles robert ashbee','guild of handicraft','birmingham guild of handicraft',
    'william de morgan','de morgan pottery',
    'home arts and industries association',
    'della robbia pottery',
    'rookwood pottery','newcomb college','doulton art pottery',
    'christopher dresser','dresser design reform',
    'lucien pissarro','eragny press',
    'liberty london','liberty & co',
  ],

  bauhaus: [
    'bauhaus','bauhaus school','walter gropius','moholy-nagy','paul klee bauhaus',
    'kandinsky bauhaus','oskar schlemmer','herbert bayer',
    'anni albers','mies van der rohe','joost schmidt',
    'bauhaus workshop','bauhaus typography',
  ],

  group_of_seven: [
    'group of seven','tom thomson','lawren harris',
    'a.y. jackson','arthur lismer','fredrick varley',
    'j.e.h. macdonald','frank carmichael','emily carr',
    'canadian wilderness painting','algonquin park art','canadian wilderness',
  ],

  high_renaissance: [
    'raphael','michelangelo','leonardo da vinci','titian',
    'high renaissance','bramante','giorgione',
    'veronese','tintoretto','correggio renaissance',
    'sfumato technique','sfumato','sistine chapel','renaissance italy art',
  ],

  mexican_muralism: [
    'diego rivera','jose clemente orozco','david siqueiros',
    'frida kahlo','mexican mural','muralismo',
    'rufino tamayo','tres grandes','rivera mural',
    'orozco mural','mexican national art',
  ],

  academic: [
    'bouguereau','william-adolphe bouguereau','alexandre cabanel','cabanel',
    'salon painting','academic painting','ecole des beaux-arts',
    'jean-leon gerome','meissonier','academic realism',
    'salon des refuses','academic nude painting',
    'lord leighton','frederic leighton academic',
    'salon des beaux','academic figure','ecole des beaux','leighton','gerome',
    'academic art',
  ],

  neoclassicism: [
    'neoclassicism','neoclassical','jacques-louis david',
    'antonio canova','canova','bertel thorvaldsen','thorvaldsen',
    'jean-auguste ingres','ingres',
    'angelica kauffmann','john flaxman','flaxman','anton mengs','mengs',
    'winckelmann','neoclassical sculpture','poussin classical',
  ],

  // ── Gnosticism & Mystery Cults — covers Gnostic sects, Mithraic/Eleusinian/Orphic/Manichaean mysteries
  // 'pleroma' excluded — matches botanical genus Pleroma kunthianum
  gnostic: [
    // Gnostic core
    'gnostic','gnosticism','gnosis','nag hammadi','pistis sophia',
    'valentinian','valentinus','abraxas','demiurge','archons gnostic',
    'cathar','manichean','manichaean','mandaean','sethian','ophite',
    'gospel of thomas','gospel of judas','gospel of philip',
    // Mystery cults covered by this theme
    'mithraic','mithras','tauroctony','mithraeum',
    'eleusinian','eleusinia','eleusis',
    'orphic','orphism',
    'dionysian mysteries','bacchic mystery','thiassos',
    'sabazios','yazidi','yezidi',
    'manichaean manuscript','manichaean painting',
    'mandaean scroll','mandaean ritual',
    'mystery cult','mystery initiation',
  ],

  // ── Ancient Egypt — keep out modern botany/zoology specimens and generic travel photos
  ancient_egypt: [
    'ancient egypt','egyptian','pharaoh','pharaonic','hieroglyph','hieroglyphic',
    'book of the dead','sarcophagus','ushabti','shabti','cartonnage','fayum',
    'ptolemaic','ptolemy','saqqara','giza','thebes','luxor','karnak','abu simbel',
    'osiris','isis','anubis','horus','hathor','amun','amen','ra','aten',
  ],

  // ── Roman Classical (ancient Rome) — disambiguate from "Roman Catholic"/"Holy Roman Empire"
  ancient_roman: [
    'roman','rome',
    'ancient rome','roman empire','roman republic','roman emperor','roman legion',
    'roman mosaic','roman fresco','roman sarcophagus','roman relief','roman coin',
    'pompeii','herculaneum','ostia','colosseum','pantheon','forum romanum',
    'augustus','hadrian','trajan','julius caesar','cicero','nero','caracalla',
    'latin inscription','roman inscription',
  ],

  // ── Norse & Viking — prevent empty MUST_MATCH (which would accept anything)
  norse: [
    'norse','viking','scandinavian','icelandic','edda','saga',
    'odin','thor','loki','freya','freyja','valhalla','yggdrasil',
    'asgard','ragnarok','valkyrie','mjolnir','mjölnir',
  ],

  // Hermeticism — omit bare 'robert fludd' (Rosicrucian / alchemy themes cover Fludd explicitly;
  // pool also caps Fludd-heavy rows). Keeps illustrated grids from ranking one encyclopedist first.
  hermetic: [
    'hermetic', 'hermes trismeg', 'corpus hermeticum', 'hermetica', 'emerald tablet',
    'poimandres', 'divine pymander', 'hermes caduceus', 'tabula smaragdina',
    'mercurius ter', 'pimander', 'asclepius dialogue', 'ficino', 'pico della mirandola',
    'agrippa', 'trithemius', 'john dee', 'kircher', 'neoplatonic', 'thoth egypt',
    'prisca theologia', 'hermetica stobaeus', 'lazzarelli hermetic',
  ],

  // ── Martinism — 'saint-martin' hyphenated matches Paris street address ──────────
  martinism: [
    'martinism','martinist','saint-martin mystic','pasqually',
    'elus coens','papus martinism','reintegration doctrine',
    'unknown philosopher martinism','martinez pascalis',
    'louis claude saint-martin','waite martinism',
  ],

  // ── Bön religion MUST_MATCH — no bare 'bon', only Bön-specific compound terms ──
  // Without this, isRelevant() returns true for everything (no MUST_MATCH = accept all).
  bon_expanded: [
    'bonpo','yungdrung','zhang zhung','tonpa shenrab',
    'bon tibet','bon religion','bon ritual','bon deity',
    'bon cosmolog','bon manuscript','bon thangka',
    'pre-buddhist tibet','tibetan bon',
  ],

  // ── Southeast Asian Art & Iconography — require strong SEA culture signal ──
  // Prevent "champa" colliding with Champaigne/Champagne and broad library results.
  southeast_asian: [
    'southeast asia','south east asia',
    'khmer','cambodia','angkor','angkor wat','bayon','apsara','devata',
    'thailand','thai','siam','sukhothai','ayutthaya','dvaravati',
    'myanmar','burmese','bagan','pagan temple',
    'vietnam','vietnamese',
    'indonesia','indonesian','java','javanese','borobudur','prambanan','majapahit','srivijaya',
    'bali','balinese','wayang',
    'philippines','filipino','ifugao','maranao',
    'malaysia','malay',
    'laos','lao','lan xang','luang prabang',
    'cham sculpture','champa kingdom','my son sanctuary','po nagar',
    'dong son','bronze drum',
    'batik','ikat','songket','lontar','lacquer',
    'keris','kris',
  ],

  // ── Pacific Island themes — remove bare ambiguous single words ───────────────
  // 'caroline' matches European female name (Greuze's "Aegina Visited by Jupiter" via
  //   the sitter/model name in Met metadata); must require 'caroline islands'.
  // 'cook' matches Captain Cook engravings, cookware, and any title with "cook".
  // 'marshall' matches the very common European surname (Marshall Field, etc.).

  caroline_islands: [
    'caroline islands','carolinian','truk lagoon','chuukese','palau','pohnpei',
    'micronesian navigation','stick chart caroline','yap island',
    'chuuk','carolinas micronesia','truk islands','ponape',
  ],

  cook_islands: [
    'cook islands','rarotonga','cook island','aitutaki','mangaia',
    'cook islander','polynesian new zealand','cook islands tapa',
    'cook islands figure','rarotongan','cook islands staff god',
  ],

  marshall_islands: [
    'marshall islands','marshallese','majuro','kwajalein','bikini atoll',
    'marshall islands mat','stick chart navigation','rebbelib','mattang',
    'maloelap','jaluit','micronesian navigation chart',
  ],

  // ── Hawaiian — MUST_MATCH explicitly set so modern health posters don't pass ──
  // 'hawaiian' alone correctly matches AIDS awareness posters from Hawaiian schools.
  // Require Hawaiian *cultural/artistic* terms to ensure quality relevance.
  hawaiian_expanded: [
    'hawaiian featherwork','hawaiian kapa','hawaiian petroglyph',
    'hawaiian tapa','hawaiian idol','hawaiian temple image',
    'hawaiian lei','king kamehameha','hawaii ancient','hawaii sacred',
    'hawaii ritual','hawaii traditional','hawaii ancestor',
    'hawaii goddess','pele goddess','hawaii mythology',
    'kapuaia','heiau','hawaii wooden','hawaii bark cloth',
    'tiki hawaiian','hawaii carving','hawaii fishhook',
  ],

  // ── Marquesas — no MUST_MATCH at all; add strong compound terms ──────────────
  // The AIC returns Simon Vouet engravings for "marquesas" search; need strict filter.
  marquesas_expanded: [
    'marquesan tattoo','marquesan carving','marquesan figure',
    'marquesas islands','marquesan art','marquesas tiki',
    'marquesan culture','marquesan wood','marquesas polynesia',
    'hakahetau','nuku hiva','hiva oa','marquesan stilt',
    'marquesan adze','marquesan club','marquesan canoe',
  ],

  // ── Yapese — anchor 'yapese weaving' puts 'weaving' in anchor RE, so now
  // 'weaving' is in ANCHOR_GENERIC. Reinforce with highly specific terms. ────────
  yapese: [
    'yapese stone money','yapese loincloth','yapese navigation',
    'yap island micronesia','yapese meeting house','yap men\'s house',
    'yapese fabric','yap ancient','yapese culture','yap ceremonial',
    'yapese chief dress','stone money yap',
  ],

  // ── Kiribati — 'kiribati' is very specific but add compound terms too ─────────
  kiribati: [
    'kiribati armor','kiribati shark-tooth','kiribati dance',
    'kiribati weaving','kiribati frigate-bird','i-kiribati',
    'kiribati gilbert','gilbert islands art','kiribati ancient',
    'kiribati warrior','kiribati traditional','tarawa kiribati',
  ],

  // ── Micronesian — require place-specific or compound terms ─────────────────
  micronesian: [
    'micronesian navigation chart','micronesian canoe','micronesian art',
    'carolinian loom','marshal islands navigation','micronesian tattoo',
    'micronesian basket','micronesian mat','palau micronesia',
    'micronesian ceremonial','pohnpei archaeology','chuuk micronesia',
    'micronesian beads','micronesian ancestral',
    // Strengthened compounds
    'marshall islands stick chart','mattang navigation','rebbelib chart',
    'palauan storyboard','yap stone money','yapese stone money',
    'nan madol','chamorro latte stone','latte stone guam',
    'caroline islands traditional','marshallese navigation',
    'palau bai meeting','belau carving','chuuk lagoon',
    'kosrae basalt','pohnpei basalt','micronesia ethnographic',
    'micronesia outrigger canoe','federated states micronesia',
    'mariana islands latte','micronesian wooden figure',
  ],

  // ── Melanesian — explicit MUST_MATCH with expanded specifics ────────────────
  melanesian: [
    'melanesian mask','melanesian figure','melanesian art',
    'papua new guinea','sepik river','asmat people',
    'solomon islands art','vanuatu traditional','new britain artifact',
    'malangan figure','melanesian carving','new ireland art',
    'melanesian shield','melanesian canoe','oceanic melanesia',
    // Strengthened compounds
    'sepik hook figure','asmat bis pole','asmat bisj pole',
    'iatmul ceremonial','abelam spirit','maprik house facade',
    'papuan gulf board','gope board','hevehe mask',
    'massim kula','malanggan openwork','new ireland malanggan',
    'solomon nguzu-nguzu','solomon kapkap','santa cruz feather',
    'vanuatu sand drawing','kanak house post','torres strait mask',
    'torres strait headdress','new guinea spirit house',
    'tolai tubuan','baining mask new britain','dukduk figure',
    'fijian tabua','fijian war club','fijian kava bowl',
  ],

  // ── Fijian — 'fijian' is fairly specific; reinforce with compound terms ────────
  fijian: [
    'fijian club','fijian pottery','fijian tapa cloth',
    'fijian whale tooth','fijian war club','masi cloth fiji',
    'tabua fiji','fijian art','fijian culture','fijian traditional',
    'fijian wooden','fijian kava','fiji islands art',
  ],

  // ── Kosrae — 'kosrae' very specific; add compounds for better discovery ────────
  kosrae: [
    'lelu ruins','kosrae stone','kosrae carving','kosrae weaving',
    'kosrae micronesia','kosrae ancient','kusaie island',
    'kosrae traditional','kosrae artifact',
  ],

  // ── Consolidated folk magic umbrellas ────────────────────────────────────
  // Avoid bare 'hex' (matches hexagonal/hexa- in object blurbs), bare 'sabbath' (Jewish art),
  // and bare 'magic' as term-rescue (matches 'magical'); see isRelevant() skip for 'magic'.
  european_folk_magic: [
    'folk magic','cunning folk','wise woman healing','wise woman healer','witch trial',
    'witches sabbath','witch sabbath','sabbath witch','sabbath witches','stregheria',
    'slavic witch','celtic witch','trolldom','noita shaman','táltos','boszorkány',
    'balkan folk charm','evil eye amulet','Romanian strigoi','hex sign','pennsylvania dutch hex',
    'powwow folk','pow-wow folk','powwow magic','brujería','bruxaria','strega','benandanti',
    'witchcraft folk','malleus maleficarum','witchfinder',
  ],
  north_american_folk_magic: [
    'hex sign','pow-wow','appalachian folk magic','ozark granny','gullah conjure',
    'hoodoo rootwork','conjure bottle','mojo bag','root doctor',
    'folk charm american','pennsylvania dutch magic','braucherei','gris-gris','lucky hand',
  ],
  latin_american_folk_magic: [
    'curanderismo','brujería','santero','folk catholicism','retablo votive','mexican retablo',
    'ex-voto folk','guatemalan costumbre','costumbre ritual','costumbre altar',
    'andean folk ritual','espanto','mal de ojo latin','limpias',
    'curandero','bruja latin','espiritismo',
    'santería','orisha cuban','lucumí',
  ],
  afro_brazilian: [
    'candomblé','orixá','umbanda','quimbanda','batuque','xangô',
    'terreiro','axé ceremony','afro-brasileiro','mina maranhão',
    'afro-brazilian sacred','egúngún ceremony','tambor','macumba',
  ],
  caribbean_spirit: [
    'vodou','lwa spirit','vévé symbol','santería','orisha','lucumí',
    'louisiana voodoo','abakuá','winti','gaga','arará',
    'diaspora spirit','caribbean ritual','spirit possession ceremony',
  ],

  // ── Alchemy across cultures & grimoires ──────────────────────────────────
  alchemy_world: [
    'neidan chinese alchemy','rasayana indian alchemy','jabir alchemy',
    'islamic alchemy','byzantine alchemy','arabic alchemical','rasa shastra',
    'taoist alchemy','sufi alchemy','daoist inner alchemy',
  ],
  grimoires: [
    'grimoire','grand grimoire','grimorium verum','black pullet',
    'key of solomon','lesser key','sworn book','picatrix',
    'magical text manuscript','book of shadows','cipher manuscript',
    'book of abramelin','magical formulary',
  ],

  // ── Consolidated Asian periods ───────────────────────────────────────────
  early_japanese: [
    'kofun haniwa','asuka Buddhist Japan','nara period Japan','tenpyo',
    'shoso-in nara','nara Buddhist sculpture','asuka temple','nara emaki',
  ],
  three_kingdoms_korea: [
    'baekje','goguryeo','koguryo','gaya','paekche','three kingdoms korea',
    'silla baekje','goguryeo mural','baekje gilt bronze',
  ],
  eurasian_steppe: [
    'khazar','pecheneg','cuman steppe','siberian nomad art',
    'steppe khanate','eurasian nomadic','half-nomadic culture',
    'golden horde','scythian','sarmatian','saka','xiongnu','hunnic','hunn',
    'pazyryk','kurgan','deer stone','tagar','ordos bronze','nomadic belt',
    'mongol invasion','ilkhanid','crimean khanate','astrakhan','nogai',
    'altai petroglyph','minusinsk','bosphoran','kerch','animal style',
  ],

  // ── Hebrew manuscripts ───────────────────────────────────────────────────
  hebrew_manuscripts: [
    'hebrew manuscript','jewish prayer book','siddur illuminated',
    'machzor manuscript','mishneh torah','zohar text','sefer raziel',
    'sefer yetzirah','megillah scroll','jewish illustrated',
  ],

  // ── Printmaking techniques ───────────────────────────────────────────────
  printmaking_techniques: [
    'stipple engraving','soft-ground etching','photo-etching',
    'woodburytype','collotype','monotype print',
    'photogravure','photomechanical print','aquatint technique',
  ],

  // ── Photography ──────────────────────────────────────────────────────────
  daguerreotype: [
    'daguerreotype','calotype','wet plate','albumen print','ambrotype',
    'tintype','salt print','cyanotype','early photograph',
  ],
  pictorialist_photography: [
    'pictorialist','gum bichromate','platinum print','Photo-Secession',
    'pictorialism','Camera Work','autochromes',
  ],
  ethnographic_photography: [
    'ethnographic photograph','anthropological photograph',
    'indigenous photograph','tribal photograph','native peoples photo',
    'Edward Curtis','colonial photography',
  ],
  documentary_photography: [
    'documentary photograph','Farm Security Administration','FSA photograph',
    'Jacob Riis','Dorothea Lange','Lewis Hine',
    'social documentary','Depression photography',
  ],
  photomontage: [
    'photomontage','photogram','rayograph','Man Ray','Hannah Höch',
    'Moholy-Nagy','Heartfield','experimental photograph','solarization',
  ],

  // ── Portraiture & Landscape ──────────────────────────────────────────────
  historical_portraiture: ['portrait painting','portrait engraving','bust portrait','court portrait'],
  royal_portraiture: ['royal portrait','king portrait','queen portrait','dynastic portrait','sovereign portrait'],
  miniature_portrait: ['portrait miniature','miniature portrait','ivory miniature','limning'],
  landscape_painting: ['landscape painting','pastoral landscape','landscape watercolour','landscape oil'],
  veduta: ['veduta','topographical view','cityscape','townscape','panoramic view'],
  garden_illustration: ['garden design','pleasure garden','formal garden','botanical garden engraving'],
  dutch_golden_age: ['Dutch Golden Age','Dutch still life','Dutch genre','Dutch interior','Holland painting 17th'],
  flemish_baroque: ['Flemish baroque','Rubens','Van Dyck','Antwerp school','Flemish painting'],

  // ── Architecture & Decorative Arts ──────────────────────────────────────
  architectural_drawing: ['architectural drawing','architectural design','elevation drawing','floor plan historic','building design'],
  ceramics_pottery: ['ceramic','pottery','earthenware','maiolica','faience','stoneware','porcelain','delftware','lustre ware'],
  metalwork_goldsmithing: [
    'goldsmith','repoussé','repousse','metalwork','silversmith',
    'bronze casting','cast bronze','bronze cast','enamel metalwork','gilt metal',
    'filigree','cloisonné','cloisonne','niello','damascene','chased silver',
  ],
  islamic_architecture: ['mosque architecture','minaret','muqarnas','arabesque architecture','madrasa','mihrab'],
  art_nouveau_architecture: ['Art Nouveau architecture','Jugendstil','Guimard','Horta','Gaudi','Secessionist building','ornamental façade'],

  // ── Caricature & Satire ──────────────────────────────────────────────────
  political_caricature: ['caricature','satirical print','political satire','lampoon','Gillray','Daumier satire'],
  social_caricature: ['social caricature','comic illustration','Punch','humorous illustration','Cruikshank','satirical drawing'],
  fairy_tale_illustration: ['fairy tale','folk tale illustration','Grimm illustration','Andersen illustration','Arthur Rackham','fairy story'],
  childrens_book_illustration: ['children book illustration','Walter Crane','Kate Greenaway','Caldecott','nursery rhyme','picture book'],

  // ── Fashion & Costume ────────────────────────────────────────────────────
  historical_fashion: ['fashion plate','costume plate','mode illustration','fashion illustration history'],
  traditional_dress: ['traditional costume','folk costume','ethnic dress','national costume','ceremonial dress'],
  theatrical_costume: ['theatrical costume','masquerade','commedia dell arte','carnival mask','Harlequin','ballet costume design'],

  // ── War & Military ───────────────────────────────────────────────────────
  medieval_military: ['tournament jousting','knight tournament','medieval battle','jousting','siege warfare','armour knight'],
  napoleonic_art: ['Napoleonic battle','battle scene painting','Waterloo battle','military painting','battle of Trafalgar'],
  war_propaganda: ['war poster','propaganda poster','recruitment poster','WWI poster','wartime poster','liberty bond'],

  // ── African Kingdoms ─────────────────────────────────────────────────────
  benin_kingdom: ['Benin bronze','Benin Kingdom','Benin court','Oba Benin','Benin plaque','Benin ivory'],
  yoruba_art: ['Yoruba','Ifá','gelede','orisha Yoruba','Epa headdress','Yoruba shrine','ògún'],
  kongo_kingdom: ['Kongo nkisi','minkisi','Kongo Kingdom','nkisi nkondi','Loango','Kongo power'],
  asante_akan: ['Asante','Akan goldweight','kente cloth','Ashanti','Akan bronze','Asante stool'],

  // ── Calima (Colombia) — require archaeology/goldwork vocabulary; block “Colombia”-only herbarium hits
  calima: [
    'calima',
    'calima culture',
    'calima region',
    'calima gold',
    'calima yotoco',
    'calima ilama',
    'calima malagana',
    'calima sonso',
    'calima ceramic',
    'calima pottery',
    'calima vessel',
    'calima pectoral',
    'calima mask',
    'calima poporo',
    'calima metalwork',
    'calima isthmian',
    'yotoco period',
    'yotoco gold',
    'yotoco style',
    'ilama period',
    'ilama gold',
    'ilama style',
    'malagana',
    'hacienda malagana',
    'sonso phase',
    'sonso calima',
    'pre-columbian calima',
    'precolumbian calima',
    'ancient colombia calima',
    'colombia calima',
    'valle del cauca calima',
    'pacific colombia calima',
    'resist paint calima',
    'cleveland museum calima',
    'metropolitan calima',
    'met calima',
    'pectoral chest ornament calima',
  ],

  // ── Islamic Sub-traditions ───────────────────────────────────────────────
  ottoman_art: ['Ottoman','Iznik','Topkapi','Ottoman calligraphy','Ottoman manuscript','Ottoman textile'],
  safavid_art: ['Safavid','Persian miniature','Safavid manuscript','Tabriz school','Behzad'],
  andalusian_moorish: ['Alhambra','Moorish','Al-Andalus','Mudéjar','Nasrid','Andalusian'],
  mamluk_art: [
    'Mamluk',
    'mamluk',
    'Bahri Mamluk',
    'Burji',
    'burji mamluk',
    'Mamluk brass',
    'Mamluk glass',
    'Mamluk enamel',
    'Mamluk manuscript',
    'Mamluk Quran',
    'Mamluk carpet',
    'Cairo Mamluk',
    'Damascus Mamluk',
    'Syrian Mamluk',
    'Egyptian Mamluk',
    'Islamic manuscript Cairo',
    'blazon mamluk',
  ],

  // ── Travel & Exploration ─────────────────────────────────────────────────
  voyage_illustration: ['voyage illustration','expedition illustration','Cook voyage','Banks expedition','natural history voyage'],
  ethnographic_illustration: [
    // Named artists — short so they match bylines in any archive
    'catlin','bodmer','eckhout','de bry','john white','le moyne','grasset',
    'racinet','ferrario','parkinson','georg forster','william hodges',
    'paul kane','seth eastman','hans staden','jean de léry',
    'catherwood','debret','merian','choris','kotzebue','langsdorff','chamisso',
    'burchell','bowditch','belzoni','david roberts','john webber',
    'joseph banks','freycinet','dumont','lesueur','solander',
    // Short subject keywords — each independently matchable in title/description
    'indigenous','native peoples','native american','tribal','aboriginal',
    'first nations','south sea','pacific islander','ethnographic','ethnological',
    'anthropological','peoples of the world','costume nations','national costume',
    'costume of all nations','american indians','plains indian','sioux',
    'mandan','ojibwe','choctaw','iroquois','tupinambá','timucua','algonquian',
    'expedition peoples','voyage peoples','savage peoples','primitive peoples',
    'peoples costume','travellers account','colonial peoples','tribal peoples',
    'native ceremony','native costume','indigenous costume','indigenous portrait',
    'costume many lands','costume of many','many lands','peoples of all nations',
    'voyage drawing','expedition drawing','voyage engraving','expedition engraving',
    'travel illustration','travel engraving','travel drawing',
    'torres strait','sámi','sami','lapland','inuit','chukchi','evenki',
    'taino','arawak','garifuna','maroon jamaica','melanesian','micronesian',
    'manners and customs','tribes of north','tribes of south','tribes of africa',
    'native life','indian life','ethnological atlas','ethnographic plate',
    'pictorial ethnography','facsimile codex',
  ],
  colonial_imagery: ['colonial imagery','imperial print','empire illustration','colonial photograph','missionary illustration'],
  orientalist_art: ['orientalist','Gérôme','Bridgman','Delacroix orient','harem painting','bazaar oriental'],

  // Nanzhao & Dali — narrow CSV terms + "dali painting" Dalí collisions starved APIs;
  // broaden to Yunnan / Three Pagodas phrases that appear in museum metadata.
  nanzhao: [
    'nanzhao','nanzhao dali','dali kingdom','kingdom of dali','three pagodas','chongsheng',
    'chongsheng temple','yunnan buddhist','nanzhao buddhist','yunnan sculpture','yunnan bronze',
    'buddhist yunnan','dali yunnan','three pagodas of','bai people yunnan',
  ],

  // Recurring Forms — avoid bare pig/goat/cat/fox/crane (surnames, idioms, papal bull).
  animals_in_art: [
    'animals in art', 'animal painting', 'animal study', 'bestiary', 'bestiary illuminated',
    'zoomorphic', 'Scythian', 'animal style', 'natural history', 'fauna', 'ornithology',
    'ichthyology', 'menagerie', 'dead game still life', 'animal locomotion',
    'equestrian', 'falconry', 'cave art animal', 'zoological', 'Apis bull', 'Bastet', 'Anubis',
    'Audubon', 'Stubbs', 'Dürer', 'Merian', 'Haeckel', 'Gould', 'Lascaux', 'aquamanile',
    'netsuke', 'kitsune', 'ouroboros',
  ],
};

module.exports = { MUST_MATCH_OVERRIDES };
