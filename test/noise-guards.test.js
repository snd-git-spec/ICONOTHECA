'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  astrologyNoiseReject,
  churchOfSatanNoiseReject,
  freemasonryNoiseReject,
  witchcraftNoiseReject,
  grimoiresNoiseReject,
  hermeticNoiseReject,
  ancientEgyptNoiseReject,
  ancientGreekNoiseReject,
  gnosticMysteryNoiseReject,
  calimaNoiseReject,
  pacificOceaniaGeographyNoiseReject,
  animalsInArtNoiseReject,
  mesoamericanPreColumbianNoiseReject,
} = require('../src/search/relevance/noise-guards');

describe('noise-guards', () => {
  describe('astrologyNoiseReject', () => {
    it('keeps zodiac / instrument signal (positive gate)', () => {
      assert.strictEqual(astrologyNoiseReject('Zodiac Man homo signorum Wellcome manuscript'), false);
      assert.strictEqual(astrologyNoiseReject('Tycho Brahe uranienborg star chart'), false);
    });
    it('keeps astrological / Indian zodiac wording that failed the old positive-only gate', () => {
      assert.strictEqual(astrologyNoiseReject('Astrological chart North Indian manuscript'), false);
      assert.strictEqual(astrologyNoiseReject('Karka rāśi Cancer sign jyotish diagram'), false);
    });
    it('drops IK Sirius sports metadata', () => {
      assert.strictEqual(astrologyNoiseReject('IK Sirius bandy team photo Uppsala'), true);
    });
    it('drops Natal South Africa atlas without chart context', () => {
      assert.strictEqual(astrologyNoiseReject('Natal South Africa geographic atlas Reclus'), true);
    });
    it('drops weak MUST-only hits (bare planetary / comet) without chart or author signal', () => {
      assert.strictEqual(astrologyNoiseReject('Opera poster Planetary suite decorative art'), true);
      assert.strictEqual(astrologyNoiseReject('Comet visible over city news photograph 2020'), true);
    });
    it('drops Herschel portrait without zodiac or chart copy', () => {
      assert.strictEqual(
        astrologyNoiseReject('Portrait of John Frederick William Herschel astronomer Julia Margaret Cameron'),
        true
      );
    });
    it('drops Open Library cover stubs and Europeana Heritage Awards architecture rows', () => {
      assert.strictEqual(astrologyNoiseReject('George Adams Astronomical & geographical essays Historical book cover'), true);
      assert.strictEqual(
        astrologyNoiseReject('Modern Art Museum Troyes European Heritage Awards Project Leader: M. Yves Boiret, Architect'),
        true
      );
    });
    it('drops political revolution Wikimedia matched on weak pool terms', () => {
      assert.strictEqual(
        astrologyNoiseReject('10th anniversary of the October Revolution in Yepifan Internet Archive Book Images'),
        true
      );
    });
  });

  describe('churchOfSatanNoiseReject', () => {
    it('keeps LaVey-era signal', () => {
      assert.strictEqual(churchOfSatanNoiseReject('Anton LaVey Satanic Bible 1969 Avon'), false);
    });
    it('keeps pre-LaVey diabolic / witchcraft subject', () => {
      assert.strictEqual(churchOfSatanNoiseReject('Witches Sabbath devil pact aquelarre print'), false);
      assert.strictEqual(churchOfSatanNoiseReject('Faust Mephistopheles compactum diaboli illustration'), false);
    });
    it('keeps Baphomet outside Christian narrative', () => {
      assert.strictEqual(churchOfSatanNoiseReject('Eliphas Lévi Baphomet Dogme et Rituel engraving'), false);
    });
    it('drops generic Last Judgment / Michael over Satan (Christian narrative)', () => {
      assert.strictEqual(
        churchOfSatanNoiseReject('Saint Michael archangel triumph over Satan last judgment altarpiece'),
        true
      );
    });
    it('drops Paradise Lost book-cover stubs without LaVey / Satanism hooks', () => {
      assert.strictEqual(churchOfSatanNoiseReject('Paradise Lost John Milton historical book cover Open Library'), true);
    });
  });

  describe('freemasonryNoiseReject', () => {
    it('keeps explicit Masonic ritual / symbol copy', () => {
      assert.strictEqual(freemasonryNoiseReject('Masonic tracing board third degree oil painting square and compass'), false);
    });
    it('drops Medicine Lodge / Mandan ethnographic false positive', () => {
      assert.strictEqual(freemasonryNoiseReject('Medicine Lodge Mandan bison dance Karl Bodmer print'), true);
    });
  });

  describe('witchcraftNoiseReject', () => {
    it('keeps witch / sabbath subject', () => {
      assert.strictEqual(witchcraftNoiseReject('Witches Sabbath Goya aquelarre etching'), false);
    });
    it('drops netsuke without witch signal', () => {
      assert.strictEqual(witchcraftNoiseReject('Ivory netsuke Edo period carving'), true);
    });
  });

  describe('grimoiresNoiseReject', () => {
    it('keeps explicit grimoire manuscript signal', () => {
      assert.strictEqual(
        grimoiresNoiseReject('Clavicula Salomonis manuscript folio with pentacles and conjurations'),
        false
      );
    });
    it('drops generic devil object without grimoire context', () => {
      assert.strictEqual(
        grimoiresNoiseReject('Ceramic bowl with devil figure, decorative object, museum collection'),
        true
      );
    });
  });

  describe('hermeticNoiseReject', () => {
    it('keeps corpus / emerald / Ficino signal', () => {
      assert.strictEqual(hermeticNoiseReject('Corpus Hermeticum Greek manuscript fifteenth century'), false);
      assert.strictEqual(hermeticNoiseReject('Marsilio Ficino translation Platonic Theology'), false);
      assert.strictEqual(hermeticNoiseReject('Splendor solis Salomon Trismosin alchemical emblem'), false);
    });
    it('drops Portable Antiquities bulk and Bik Van der Pol contemporary phrase piece', () => {
      assert.strictEqual(
        hermeticNoiseReject('EARLY MEDIEVAL BROOCH Portable Antiquities Scheme'),
        true
      );
      assert.strictEqual(
        hermeticNoiseReject('Elements of composition As above, so below Bik Van der Pol offset lithography Global Contemporary'),
        true
      );
    });
    it('drops Blake Job plates and Dürer crucifixion without hermetic hook', () => {
      assert.strictEqual(
        hermeticNoiseReject('When the morning Stars sang together William Blake Job engraving'),
        true
      );
      assert.strictEqual(
        hermeticNoiseReject('The Crucifixion Albrecht Dürer woodcut European Art'),
        true
      );
    });
  });

  describe('ancientEgyptNoiseReject', () => {
    it('drops Louvre room photo with no pharaonic signal', () => {
      assert.strictEqual(
        ancientEgyptNoiseReject('Room 12 of the Louvre gallery photograph french painting'),
        true
      );
    });
    it('keeps Osiris / Nile MUST_MATCH-style anchors', () => {
      assert.strictEqual(ancientEgyptNoiseReject('Osiris judgment hall papyrus fragment'), false);
      assert.strictEqual(ancientEgyptNoiseReject('Nile river festival photograph Cairo'), false);
    });
    it('keeps Heqanakht / dynasty wording', () => {
      assert.strictEqual(
        ancientEgyptNoiseReject('Heqanakht Letter to Merisu Middle Kingdom papyrus'),
        false
      );
    });
  });

  describe('ancientGreekNoiseReject', () => {
    it('keeps tetradrachm / vase painting signal', () => {
      assert.strictEqual(ancientGreekNoiseReject('Head of Athena tetradrachm ca. 450 BC'), false);
      assert.strictEqual(ancientGreekNoiseReject('Attic red-figure kylix symposium scene'), false);
    });
    it('drops Piranesi without classical object hook', () => {
      assert.strictEqual(
        ancientGreekNoiseReject('Antik skole Giovanni Battista Piranesi radering græsk stil'),
        true
      );
    });
  });

  describe('gnosticMysteryNoiseReject', () => {
    it('drops MRI / diagnosis medical noise', () => {
      assert.strictEqual(gnosticMysteryNoiseReject('Brain MRI diagnosis report clinical imaging'), true);
    });
    it('keeps lion + pair when Mithra context present (not zoo noise)', () => {
      assert.strictEqual(
        gnosticMysteryNoiseReject('Roman terracotta pair of lions Mithra rock birth scene'),
        false
      );
    });
    it('drops circus lion without gnostic signal', () => {
      assert.strictEqual(
        gnosticMysteryNoiseReject('Costumed performer with trained lion Wirth circus Brisbane 1903'),
        true
      );
    });
  });

  describe('pacificOceaniaGeographyNoiseReject', () => {
    it('rejects Kimberley + South Africa / Boer-era metadata (not WA rock art)', () => {
      assert.strictEqual(
        pacificOceaniaGeographyNoiseReject('Kimberley, South Africa: diamond mine washing gear Woodburytype 1888', 'aboriginal'),
        true
      );
    });
    it('keeps Australian Kimberley / Queensland cave context', () => {
      assert.strictEqual(
        pacificOceaniaGeographyNoiseReject(
          'Interior limestone cave Chillagoe-Mungana National Park Queensland Australia',
          'aboriginal'
        ),
        false
      );
    });
    it('rejects Yale-style missionary church interior in Africa without Pacific cues', () => {
      assert.strictEqual(
        pacificOceaniaGeographyNoiseReject(
          'Interior of church, Kimpako, Congo, ca. 1920-1940',
          'aboriginal'
        ),
        true
      );
    });
    it('rejects interior view of church in China mission metadata', () => {
      assert.strictEqual(
        pacificOceaniaGeographyNoiseReject(
          'Interior view of Church at Christmas, Nanking',
          'aboriginal'
        ),
        true
      );
    });
    it('keeps PNG church interior when Papua New Guinea is in the title', () => {
      assert.strictEqual(
        pacificOceaniaGeographyNoiseReject(
          'Interior of a church and a path through the forest, Ononge, Papua New Guinea, ca. 1900',
          'polynesian'
        ),
        false
      );
    });
  });

  describe('calimaNoiseReject', () => {
    it('keeps Calima gold pectoral wording', () => {
      assert.strictEqual(calimaNoiseReject('calima yotoco gold pectoral cleveland museum'), false);
    });
    it('drops row with no Calima culture signal', () => {
      assert.strictEqual(calimaNoiseReject('generic pre-columbian pottery fragment'), true);
    });
    it('drops Quimbaya when Calima core missing', () => {
      assert.strictEqual(calimaNoiseReject('quimbaya gold poporo votive'), true);
    });
  });

  describe('mesoamericanPreColumbianNoiseReject', () => {
    it('drops European minnesang and Palatina labels without Mesoamerican signal', () => {
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject('Minnesang illustration, Cod. Pal. germ. 848'),
        true
      );
    });
    it('drops Codex Manesse and Heidelberg cpg848 folios', () => {
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject(
          'Codex Manesse (Große Heidelberger Liederhandschrift) – 173v Heidelberg University Library'
        ),
        true
      );
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject(
          'https://digi.ub.uni-heidelberg.de/diglit/cpg848 folio'
        ),
        true
      );
    });
    it('keeps Codex Mendoza and Zapotec material', () => {
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject('Bladzijde van de Codex Mendoza aztec tribute'),
        false
      );
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject('M0012357: Zapotec funerary urn, 7th century'),
        false
      );
    });
    it('drops bare codex and European manuscript illumination without Mesoamerican signal', () => {
      assert.strictEqual(mesoamericanPreColumbianNoiseReject('Medieval gospel book illuminated manuscript'), true);
      assert.strictEqual(mesoamericanPreColumbianNoiseReject('Zoomorphic initial (bird)'), true);
    });
    it('drops Iximaya pseudohistory without matching substring maya', () => {
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject('Iximaya: the lost city lithograph Yale Mayaboons'),
        true
      );
    });
    it('drops NYPL classical statue and Europeana generic object-tag titles', () => {
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject('Classical statue, nude male in landscape'),
        true
      );
      assert.strictEqual(
        mesoamericanPreColumbianNoiseReject('figurin, skulptur, figur, figure'),
        true
      );
    });
  });

  describe('animalsInArtNoiseReject', () => {
    it('keeps bestiary and natural history signals', () => {
      assert.strictEqual(animalsInArtNoiseReject('Aberdeen Bestiary illuminated manuscript lion'), false);
      assert.strictEqual(animalsInArtNoiseReject('John James Audubon bird illustration plate'), false);
      assert.strictEqual(animalsInArtNoiseReject('Lascaux cave painting bison prehistoric'), false);
    });
    it('keeps Stubbs and glyptic compounds', () => {
      assert.strictEqual(animalsInArtNoiseReject('George Stubbs horse anatomy painting'), false);
      assert.strictEqual(animalsInArtNoiseReject('Roman animal cameo intaglio glyptic'), false);
    });
    it('keeps unambiguous animals and ambiguous with art medium', () => {
      assert.strictEqual(animalsInArtNoiseReject('Watercolour study of a tiger in a landscape'), false);
      assert.strictEqual(animalsInArtNoiseReject('Engraving of a horse in a stable'), false);
    });
    it('drops surname and idiom collisions', () => {
      assert.strictEqual(animalsInArtNoiseReject('Bear Grylls survival television photograph'), true);
      assert.strictEqual(animalsInArtNoiseReject('Portrait of Lord Crane diplomat'), true);
      assert.strictEqual(animalsInArtNoiseReject('Papal bull market document 1620'), true);
      assert.strictEqual(animalsInArtNoiseReject('Construction crane operator safety manual'), true);
    });
    it('drops veterinary and modern non-art', () => {
      assert.strictEqual(animalsInArtNoiseReject('Veterinary anatomy horse dissection plate'), true);
      assert.strictEqual(animalsInArtNoiseReject('Wildlife camera trap forest photograph'), true);
      assert.strictEqual(animalsInArtNoiseReject('Animal rights protest poster'), true);
    });
    it('drops ambiguous animal without art medium', () => {
      assert.strictEqual(animalsInArtNoiseReject('Fox news documentary still'), true);
      assert.strictEqual(animalsInArtNoiseReject('The bull market rally continued'), true);
    });
  });
});
