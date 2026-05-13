'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { isRelevant, getMustMatchRe } = require('../src/search/relevance');
const {
  ancientEgyptNoiseReject,
  ancientGreekNoiseReject,
  gnosticMysteryNoiseReject,
  norseMythologyNoiseReject,
  persianZoroastrianNoiseReject,
  slavicPreChristianNoiseReject,
  universalWeakMetadataReject,
  occultRevivalClusterNoiseReject,
  faerieArtNoiseReject,
  artsCraftsNoiseReject,
  anatomyNoiseReject,
} = require('../src/search/relevance/noise-guards');

describe('relevance', () => {
  it('hermetic: rejects contemporary as above so below matched via anchors', () => {
    const w = {
      title: 'Elements of composition As above, so below',
      description: 'Bik Van der Pol 2011 offset lithography Global Contemporary Art',
      artist: '',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'hermetic'), false);
  });

  it('hermetic: keeps Corpus Hermeticum style records', () => {
    const w = {
      title: 'Corpus Hermeticum Latin manuscript',
      description: 'Fifteenth century Florence',
      artist: '',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'hermetic'), true);
  });

  it('accepts when theme has no MUST_MATCH filter', () => {
    const w = { title: 'Anything', description: '', artist: '', medium: '' };
    assert.strictEqual(isRelevant(w, 'nonexistent_theme_key_xyz'), true);
  });

  it('alchemy: rejects generic philosopher title without stone / hermetic hook', () => {
    const w = {
      title: "Philosopher's retreat",
      description: 'Oil on canvas',
      artist: 'Corot',
      medium: 'oil',
      _searchTerm: 'lapis philosophorum',
    };
    assert.strictEqual(isRelevant(w, 'alchemy'), false);
  });

  it('grimoires: rejects decorative devil bowl matched via broad occult wording', () => {
    const w = {
      title: 'Ceramic bowl with devil figure',
      description: 'Decorative object from museum collection',
      artist: '',
      medium: 'Ceramic bowl',
      _searchTerm: 'demonology grimoire',
    };
    assert.strictEqual(isRelevant(w, 'grimoires'), false);
  });

  it('grimoires: keeps named grimoire manuscript rows', () => {
    const w = {
      title: 'Clavicula Salomonis',
      description: 'Illuminated manuscript folio with pentacles and conjurations',
      artist: '',
      medium: 'Manuscript',
      _searchTerm: 'key of solomon manuscript',
    };
    assert.strictEqual(isRelevant(w, 'grimoires'), true);
  });

  it('astrology: rejects sirius sports club without celestial context', () => {
    const w = {
      title: 'IK Sirius bandy team photo',
      description: '',
      artist: '',
      medium: '',
      _searchTerm: 'zodiac wheel',
    };
    assert.strictEqual(isRelevant(w, 'astrology'), false);
  });

  it('ancient_egypt: rejects Alma-Tadema Exodus scene after MUST_MATCH hit', () => {
    const w = {
      title: "Death of the Pharaoh's Firstborn Son (Ex. 12:29)",
      description: 'Victorian painting',
      artist: 'Lawrence Alma-Tadema',
      medium: 'Oil on canvas',
    };
    assert.strictEqual(isRelevant(w, 'ancient_egypt'), false);
  });

  it('ancient_egypt: accepts Heqanakht papyrus', () => {
    const w = {
      title: 'Heqanakht Letter (III) to Merisu',
      description: 'Papyrus, ink; Middle Kingdom',
      artist: 'Unknown',
      medium: 'Papyrus, ink',
    };
    assert.strictEqual(isRelevant(w, 'ancient_egypt'), true);
  });

  it('ancient_egypt noise: rejects El Greco without pharaonic context', () => {
    assert.strictEqual(
      ancientEgyptNoiseReject('Cardinal Fernando Niño de Guevara El Greco oil on canvas'),
      true
    );
  });

  it('ancient_egypt noise: keeps Hatshepsut statue', () => {
    assert.strictEqual(
      ancientEgyptNoiseReject('Large Seated Statue of Hatshepsut granite ca. 1479–1458 B.C. Metropolitan Museum'),
      false
    );
  });

  it('ancient_greek: keeps Achilles neoclassical model (MUST myth hit)', () => {
    const w = {
      title: 'Achilles Arming',
      description: 'Model',
      artist: 'Banks, Thomas (RA)',
      medium: 'Model',
      _searchTerm: 'hellenistic',
    };
    assert.strictEqual(isRelevant(w, 'ancient_greek'), true);
  });

  it('ancient_greek: rejects Orthodox iconography after MUST “classical” in museum copy', () => {
    const w = {
      title: 'Sfântul Haralambie legând ciuma',
      description: 'Religious icon in classical style from the collection',
      artist: 'Unknown',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'ancient_greek'), false);
  });

  it('ancient_greek noise: rejects Piranesi architectural fantasy', () => {
    assert.strictEqual(
      ancientGreekNoiseReject('Antik skole Giovanni Battista Piranesi radering græsk stil'),
      true
    );
  });

  it('ancient_greek noise: keeps tetradrachm wording', () => {
    assert.strictEqual(ancientGreekNoiseReject('Head of Pallas tetradrachm ca. 190 BC'), false);
  });

  it('gnostic MUST: word boundaries block diagnosis, agnostic, dimorphic', () => {
    const re = getMustMatchRe('gnostic');
    assert.strictEqual(re.test('diagnostic medical manuscript prognosis'), false);
    assert.strictEqual(re.test('agnostic philosophy essay'), false);
    assert.strictEqual(re.test('dimorphic crystal habit polymorphic'), false);
    assert.strictEqual(re.test('Valentinian theology fragment'), true);
    assert.strictEqual(re.test('Nag Hammadi codex binding'), true);
  });

  it('gnostic noise: rejects circus lion and Steiff Leo', () => {
    assert.strictEqual(
      gnosticMysteryNoiseReject('Costumed performer with trained lion Wirth circus Brisbane 1903'),
      true
    );
    assert.strictEqual(gnosticMysteryNoiseReject('Leo Margarete Steiff GmbH soft toy'), true);
  });

  it('gnostic noise: keeps Yaldabaoth lion-faced and Mithras', () => {
    assert.strictEqual(
      gnosticMysteryNoiseReject('Yaldabaoth lion-faced demiurge on magical gem'),
      false
    );
    assert.strictEqual(gnosticMysteryNoiseReject('Mithraic tauroctony relief Rome'), false);
  });

  it('norse_mythology: rejects Odilon Redon (odin substring in artist name)', () => {
    const w = {
      title: 'The Chariot of Apollo',
      description: 'Oil on canvas',
      artist: 'Odilon Redon',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'norse_mythology'), false);
  });

  it('norse_mythology: rejects Argonauts Greek panels', () => {
    const w = {
      title: 'Scenes from the Story of the Argonauts',
      description: '',
      artist: 'Jacopo di Arcangelo (called Jacopo del Sellaio)',
      medium: 'Tempera on wood',
    };
    assert.strictEqual(isRelevant(w, 'norse_mythology'), false);
  });

  it('norse_mythology: rejects Valhalla as place name without myth context', () => {
    assert.strictEqual(
      norseMythologyNoiseReject('Valhalla. Vy från Stationsgatan. Foto 1926. Hartman'),
      true
    );
  });

  it('norse_mythology noise: keeps explicit Eddic / Norse subject', () => {
    assert.strictEqual(
      norseMythologyNoiseReject('Völuspá manuscript illustration poetic edda Norse creation myth'),
      false
    );
  });

  it('norse noise: rejects when substring thor is only from "author" (MUST_MATCH false positive)', () => {
    assert.strictEqual(
      norseMythologyNoiseReject('Foot, Mummy Unknown author photograph museum'),
      true
    );
  });

  it('norse (Norse & Viking): rejects author-thor false positive like norse_mythology', () => {
    const w = {
      title: 'Cartonnage fragment',
      description: 'Unknown author. Photograph.',
      artist: '',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'norse'), false);
  });

  it('norse (Norse & Viking): rejects Valhalla as place / hotel without myth context', () => {
    const w = {
      title: 'Stora hotellet Valhalla havsvik',
      description: 'okänd fotografi',
      artist: '',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'norse'), false);
  });

  it('ancient_egypt: rejects Hebron lecture slide that only mentions Egypt in passing', () => {
    assert.strictEqual(
      ancientEgyptNoiseReject(
        'Hebron historic lecture booklet tanis in Egypt David first capital Absolom'
      ),
      true
    );
  });

  it('persian: rejects Persian cat show and botanical cyclamen false positives', () => {
    assert.strictEqual(
      persianZoroastrianNoiseReject('Washington Wardman Park Persian cat show Edna Doughty Louise Grogan'),
      true
    );
    assert.strictEqual(persianZoroastrianNoiseReject('Cyclamen sp. botanic garden specimen'), true);
  });

  it('persian: keeps Parsee / Parsi documentary rows', () => {
    assert.strictEqual(
      persianZoroastrianNoiseReject('Parsee Priests Western India Parsi Zoroastrian costume photograph'),
      false
    );
  });

  it('slavic: rejects Bakst 1917 militia costume plate', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject(
        'Militsiya uniform project spring 1917 Bakst theatrical costume journal Odessa'
      ),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject(
        'Форма милиции 1917 года Проект формы милиционеров весны 1917. Рисунок из одесского журнала художника Льва Бакста'
      ),
      true
    );
  });

  it('slavic: keeps Vasnetsov Koshchei folklore', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('Vasnetsov Koshchei the Deathless postcard Russian folklore'),
      false
    );
  });

  it('slavic: rejects IA exhibition catalog crop', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('Viktor Vasnetsov Catalogo della mostra di belle arti page 481 crop'),
      true
    );
  });

  it('slavic: rejects Pontiac Firebird car photos and Cypriot Red Polished Ware false positives', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('1967 Pontiac Firebird convertible Hamptons Wikimedia Commons'),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject('Red Polished Ware Plank Figure Cypriot -200 J. Paul Getty Museum'),
      true
    );
  });

  it('slavic: rejects Proglas / Cyrillic missionary and Slavic composers portrait', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('Proglas 269 alphabet of Cyril Glagolitic manuscript'),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject('Repin Slavic Composers 1872'),
      true
    );
  });

  it('slavic: keeps Lotte Reiniger Firebird film title without car keywords', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('The Firebird Lotte Reiniger 1930s Victoria and Albert Museum'),
      false
    );
  });

  it('slavic: rejects Rückert silverware, Yak+Bylina airport, Red Fairy Book pan-European plates', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('Tea Caddy Feodor Rückert Russian enamel silver Cleveland'),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject('Yakovlev Yak-40 Bylina AN1466205 Wikimedia'),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject('Page 52 illustration The Red Fairy Book H J Ford'),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject('The Mythology of All Races Vol 3 Celtic and Slavic MacCulloch'),
      false
    );
  });

  it('slavic: rejects Pskov Orthodox icon bulk, Polona concert ephemera, Tobias false positive', () => {
    assert.strictEqual(
      slavicPreChristianNoiseReject('Paraskeva with saints (Pskov, 16th c, GTG)'),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject(
        'Programme Corpus Christi Church Brixton Polona Polish Social Centre concert 1943'
      ),
      true
    );
    assert.strictEqual(
      slavicPreChristianNoiseReject('Untitled Gert and Uwe Tobias Romanian born 2006 Princeton'),
      true
    );
  });

  it('universal: rejects Portable Antiquities bulk find on esoteric theme', () => {
    assert.strictEqual(
      universalWeakMetadataReject('ROMAN BROOCH Unknown Portable Antiquities Scheme', 'hermetic'),
      true
    );
  });

  it('universal: rejects PAS helmet rows without occult rescue', () => {
    assert.strictEqual(
      universalWeakMetadataReject('EARLY MEDIEVAL HELMET Unknown · 600 Portable Antiquities Scheme', 'hermetic'),
      true
    );
  });

  it('universal: rejects Europeana-style PAS object titles without naming the scheme', () => {
    assert.strictEqual(
      universalWeakMetadataReject('Post Medieval finger ring metal detecting record 1850', 'hermetic'),
      true
    );
  });

  it('universal: keeps PAS row when alchemical / hermetic context appears', () => {
    assert.strictEqual(
      universalWeakMetadataReject(
        'ROMAN RING Portable Antiquities Scheme find discussed in alchemical sigil study',
        'hermetic'
      ),
      false
    );
  });

  it('universal: does not reject PAS-style text on ancient classical theme', () => {
    assert.strictEqual(
      universalWeakMetadataReject('ROMAN BROOCH Unknown Portable Antiquities Scheme', 'ancient_roman'),
      false
    );
  });

  it('universal: rejects Europeana tag-only metadata', () => {
    assert.strictEqual(universalWeakMetadataReject('fotografi, photograph', 'divination'), true);
  });

  it('universal: keeps substantive tarot / divination title', () => {
    assert.strictEqual(
      universalWeakMetadataReject('Visconti-Sforza tarot card painted fifteenth century', 'divination'),
      false
    );
  });

  it('faerie_art noise: rejects Brewster carriage sheet matched only via anchor (e.g. forest)', () => {
    const w = {
      title: 'Phaeton #347',
      description: 'pen and ink; forest in distance',
      artist: 'Brewster & Co.',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'faerie_art'), false);
  });

  it('faerie_art noise: keeps Spenser / Fairy Queen print', () => {
    const w = {
      title: 'From Spenser Fairy Queen Liber Studiorum plate 36',
      description: 'Print',
      artist: 'J. M. W. Turner',
      medium: 'Print',
    };
    assert.strictEqual(isRelevant(w, 'faerie_art'), true);
  });

  it('faerie_art noise: direct guard rejects carriage inventory without fairy signal', () => {
    assert.strictEqual(faerieArtNoiseReject('Landau #888 Brewster & Co. pen and ink'), true);
    assert.strictEqual(faerieArtNoiseReject('From Spenser Fairy Queen Turner Hodgetts'), false);
  });

  it('arts_crafts noise: rejects Luca della Robbia and Civil War / van Alsloot false positives', () => {
    assert.strictEqual(artsCraftsNoiseReject('Madonna Luca della Robbia glazed terracotta Florence'), true);
    assert.strictEqual(
      artsCraftsNoiseReject('Camp at Cumberland Landing Alexander Gardner Union Army Civil War photograph'),
      true
    );
    assert.strictEqual(artsCraftsNoiseReject('Denys van Alsloot Brussels Ommegang 1615 Senior Guilds'), true);
  });

  it('arts_crafts noise: keeps British Della Robbia pottery studio', () => {
    assert.strictEqual(
      artsCraftsNoiseReject('Della Robbia Pottery Birkenhead vase arts and crafts ceramic'),
      false
    );
  });

  it('arts_crafts: keeps William Morris style row', () => {
    const w = {
      title: 'Willow Bough wallpaper',
      description: 'William Morris design Morris & Co. textile V&A',
      artist: '',
      medium: 'wallpaper',
    };
    assert.strictEqual(isRelevant(w, 'arts_crafts'), true);
  });

  it('botanical: rejects travel photo book matched only via loose anchor tokens', () => {
    const w = {
      title: 'Wharncliffe, Wortley, Photographically Illustrated by Theophilus Smith',
      description: '',
      artist: '',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'botanical'), false);
  });

  it('botanical: rejects Schongauer engraving without botanical subject', () => {
    const w = {
      title: 'The Flight into Egypt',
      description: 'Engraving religious',
      artist: 'Martin Schongauer',
      medium: 'engraving',
    };
    assert.strictEqual(isRelevant(w, 'botanical'), false);
  });

  it('anatomy: rejects botanical Temple of Flora plate', () => {
    const w = {
      title: 'The American Cowslip, Plate 26',
      description: 'Temple of Flora botanical illustration',
      artist: 'Thomas Warner',
      medium: 'print',
    };
    assert.strictEqual(isRelevant(w, 'anatomy'), false);
  });

  it('anatomy noise: rejects Astronomia celestial print', () => {
    assert.strictEqual(anatomyNoiseReject('Astronomia Cleyn celestial chart'), true);
    assert.strictEqual(anatomyNoiseReject('Vesalius anatomical plate skeleton'), false);
  });

  it('occult cluster noise: rejects Maya fringe mysticism and Shakespeare', () => {
    assert.strictEqual(
      occultRevivalClusterNoiseReject('Sacred mysteries among the Mayas and the Quiches 11500 years ago', 'theosophy'),
      true
    );
    assert.strictEqual(
      occultRevivalClusterNoiseReject('Hamlet Prince of Denmark engraving', 'hermetic', 'Hamlet'),
      true
    );
  });

  it('occult cluster noise: keeps rows with clear occult hooks', () => {
    assert.strictEqual(
      occultRevivalClusterNoiseReject('Helena Blavatsky portrait photograph theosophical society', 'theosophy'),
      false
    );
    assert.strictEqual(
      occultRevivalClusterNoiseReject('Masonic tracing board third degree oil painting', 'freemasonry'),
      false
    );
  });

  it('occult cluster: isRelevant rejects Hamlet despite divination keyword in description', () => {
    const w = {
      title: 'Hamlet',
      description: 'Theatrical print tarot exhibition catalog playing card',
      artist: '',
      medium: '',
    };
    assert.strictEqual(isRelevant(w, 'divination'), false);
  });
});
