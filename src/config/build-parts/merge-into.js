'use strict';
/**
 * Extracted from build-themes.js — edit here or re-run scripts/extract-build-themes-parts.js
 */
// Key = theme to hide, value = parent key whose terms absorb it.
// These themes still exist in the backend THEMES object (for search quality)
// but do NOT appear as buttons in the UI.
//
// RULE: No individual artist/person names as UI buttons.
//       Artist names belong as search TERMS within broader thematic categories.
//
// Sampling: theme-term-pool.js unions each parent's terms/anchors with every key that
// MERGE_INTO maps into that parent (transitive), so hidden children still drive queries.
const MERGE_INTO = {
  // ── Single occult philosophers → closest thematic parent ─────────────────
  eliphas_levi_expanded:   'theosophy',
  papus_expanded:          'theosophy',
  fulcanelli:              'alchemy',
  canseliet:               'alchemy',
  guenon:                  'hermetic',
  evola:                   'hermetic',

  // ── Single spiritual/abstract artists → Visionary & Surrealist ───────────
  hilma_af_klint:           'visionary',
  emma_kunz:                'visionary',
  ad_reinhardt:             'visionary',
  agnes_martin_spiritual:   'visionary',
  barnett_newman:           'visionary',
  mark_rothko_spiritual:    'visionary',

  // ── Artist-named print series → Master Prints & Engravings or thematic parent ──
  rembrandt_series:        'engraving',    // old master etchings
  durer_passion:           'engraving',    // Dürer — old master woodcuts/engravings
  callot_series:           'engraving',    // Callot — baroque prints
  piranesi_series:         'engraving',    // Piranesi — architecture/ruin prints
  hogarth_series:          'engraving',    // Hogarth — satirical/narrative prints
  flaxman_series:          'neoclassicism',// Flaxman — neoclassical outlines
  blake_series:            'visionary',    // Blake — prophetic illuminated books
  goya_series_expanded:    'romantic',     // Goya — Caprichos / Disasters of War
  klinger_series:          'symbolism',    // Klinger — German symbolist prints
  munch_series:            'expressionism',// Munch — expressionist prints
  kollwitz_series:         'expressionism',// Kollwitz — expressionist prints
  ensor_series:            'symbolism',    // Ensor — symbolist/expressionist prints

  // ── Duplicate / overly narrow expansions covered by parent ───────────────
  theosophy_expanded:      'theosophy',
  anthroposophy_expanded:  'theosophy',
  thelema_expanded:        'theosophy',
  golden_dawn_expanded:    'theosophy',
  oto:                     'theosophy',

  // ── Eastern Religions _expanded duplicates → canonical parent ────────────
  buddhist_expanded:       'buddhist',
  hindu_expanded:          'hindu',
  islamic_expanded:        'islamic',
  jain_expanded:           'jain',

  // ── Esoteric _expanded duplicates ─────────────────────────────────────────
  ceremonial_expanded:     'ceremonial',

  // ── African & Diasporic _expanded duplicates ──────────────────────────────
  west_african_expanded:   'west_african',
  central_african_expanded:'central_african',

  // ── Indigenous Americas _expanded duplicates ──────────────────────────────
  amazonian_expanded:      'amazonian',
  andean_expanded:         'andean',
  mesoamerican_expanded:   'mesoamerican',
  north_american_expanded: 'north_american',

  // ── Pacific & Oceania _expanded duplicates ────────────────────────────────
  aboriginal_expanded:     'aboriginal',
  melanesian_expanded:     'melanesian',
  polynesian_expanded:     'polynesian',

  // ── Regional folk magic → European Folk Magic umbrella ──────────────────
  witchcraft_italian:          'european_folk_magic',
  witchcraft_spanish:          'european_folk_magic',
  witchcraft_portuguese:       'european_folk_magic',
  witchcraft_scandinavian:     'european_folk_magic',
  witchcraft_finnish:          'european_folk_magic',
  witchcraft_slavic:           'european_folk_magic',
  witchcraft_celtic:           'european_folk_magic',
  greek_folk_magic:            'european_folk_magic',
  balkan_folk_magic:           'european_folk_magic',
  romanian_folk_magic:         'european_folk_magic',
  hungarian_folk_magic:        'european_folk_magic',

  // ── North American folk magic → umbrella ────────────────────────────────
  pennsylvania_dutch:          'north_american_folk_magic',
  appalachian_folk:            'north_american_folk_magic',
  ozark_folk:                  'north_american_folk_magic',
  gullah_gullah:               'north_american_folk_magic',

  // ── Latin American folk magic → umbrella ────────────────────────────────
  peruvian_curanderismo:       'latin_american_folk_magic',
  mexican_curanderismo:        'latin_american_folk_magic',
  guatemalan_costumbre:        'latin_american_folk_magic',
  andean_folk_catholicism:     'latin_american_folk_magic',

  // ── Afro-Brazilian traditions → umbrella ────────────────────────────────
  batuque:                     'afro_brazilian',
  xango:                       'afro_brazilian',
  omoloko:                     'afro_brazilian',
  mina:                        'afro_brazilian',
  brazilian_candomble_expanded:'afro_brazilian',
  brazilian_umbanda:           'afro_brazilian',
  brazilian_quimbanda:         'afro_brazilian',

  // ── Caribbean & diaspora spirit traditions → umbrella ───────────────────
  gaga:                        'caribbean_spirit',
  winti:                       'caribbean_spirit',
  arara:                       'caribbean_spirit',
  abakua:                      'caribbean_spirit',
  haitian_vodou_expanded:      'caribbean_spirit',
  louisiana_voodoo_expanded:   'caribbean_spirit',
  cuban_santeria_expanded:     'caribbean_spirit',

  // ── Alchemy regional variants → world alchemy ───────────────────────────
  alchemy_chinese:             'alchemy_world',
  alchemy_indian:              'alchemy_world',
  alchemy_islamic:             'alchemy_world',
  alchemy_byzantine:           'alchemy_world',
  spagyric:                    'alchemy_world',

  // ── Alchemy / esoteric micro-themes → broader pool ──────────────────────
  alchemy_women:               'alchemy',

  // ── Ceremonial / fringe occult with thin distinct imagery ───────────────
  enochian:                    'ceremonial',
  chaos_magic:                 'ceremonial',
  discordian:                  'ceremonial',
  temple_of_set:               'church_of_satan',

  // ── Finnish folk magic duplicate → European umbrella ────────────────────
  finnish_folk_magic_expanded: 'european_folk_magic',

  // ── Astrology sub-types with no distinct visual signature ───────────────
  astrology_mundane:           'astrology',
  astrology_horary:            'astrology',
  astrology_electional:        'astrology',
  astrology_tibetan:           'astrology',
  astrology_indian:            'astrology',
  astrology_medical:           'astrology',

  // ── Individual grimoires → Grimoires & Magical Texts ────────────────────
  demonology_grand_grimoire:   'grimoires',
  demonology_black_pullet:     'grimoires',
  demonology_red_dragon:       'grimoires',
  demonology_grimorium_verum:  'grimoires',
  demonology_san_cipriano:     'grimoires',

  // ── Early Japanese periods → Early Japanese Art umbrella ────────────────
  kofun:                       'early_japanese',
  asuka:                       'early_japanese',
  nara:                        'early_japanese',

  // ── Korean kingdoms → Three Kingdoms Korea ──────────────────────────────
  baekje:                      'three_kingdoms_korea',
  goguryeo:                    'three_kingdoms_korea',
  gaya:                        'three_kingdoms_korea',
  tamna:                       'three_kingdoms_korea',

  // ── Duplicate / sparse steppe cultures ──────────────────────────────────
  sarmatian:                   'scythian',
  khazar:                      'eurasian_steppe',
  pecheneg:                    'eurasian_steppe',
  siberian:                    'eurasian_steppe',
  xiongnu:                     'eurasian_steppe',
  golden_horde:                'eurasian_steppe',

  // ── Silk Road / Central Asia thin splits → broader parents ─────────────
  tokharian:                   'central_asian',
  khotanese:                   'central_asian',
  bactrian:                    'greco_bactrian',

  // ── Japanese period split (Muromachi → Kamakura parent in UI) ───────────
  muromachi:                   'kamakura',

  // ── Mesopotamian Kish mis-filed / thin standalone ───────────────────────
  kish:                        'mesopotamian',

  // ── Micronesian sub-islands → Micronesian Art ───────────────────────────
  caroline_islands:            'micronesian',
  palauan_expanded:            'micronesian',
  yapese:                      'micronesian',
  pohnpei:                     'micronesian',
  kosrae:                      'micronesian',

  // ── Sparse Pacific Islands → Polynesian & Pacific ───────────────────────
  niue:                        'polynesian',
  tokelau:                     'polynesian',
  moriori:                     'polynesian',

  // ── Hebrew liturgical sub-types → Hebrew Sacred Manuscripts ─────────────
  siddur:                      'hebrew_manuscripts',
  megillah:                    'hebrew_manuscripts',
  mishneh_torah:               'hebrew_manuscripts',
  zohar:                       'hebrew_manuscripts',
  sefer_raziel:                'hebrew_manuscripts',
  sefer_yetzirah:              'hebrew_manuscripts',

  // ── Niche printmaking techniques → Historic Printmaking Techniques ────────
  soft_ground_etching:         'printmaking_techniques',
  photo_etching:               'printmaking_techniques',
  woodburytype:                'printmaking_techniques',
  collotype:                   'printmaking_techniques',
  stipple_engraving:           'printmaking_techniques',
  monotype:                    'printmaking_techniques',
  steel_engraving:             'printmaking_techniques',
  wood_engraving:              'printmaking_techniques',

  // ── Ecuadorian pre-Columbian thin cultures → Valdivia coast umbrella ───
  machalilla:                  'valdivia',
  chorrera:                    'valdivia',

  // ── North American southwest / Great Basin → broader regions ────────────
  patayan:                     'north_american',
  fremont:                     'north_american',
  mogollon:                    'ancestral_pueblo',

  // ── Andean / Caribbean thin archaeology ─────────────────────────────────
  chinchorro:                  'andean',
  ciboney:                     'taino',

  // ── Shamanism regional splits → Siberian umbrella (cross-child sampling) ─
  saami_shamanism_expanded:    'siberian_shamanism_expanded',
  mongolian_shamanism:         'siberian_shamanism_expanded',
  tungusic_shamanism:          'siberian_shamanism_expanded',

  // ── Mesoamerican codex splits → single umbrella ─────────────────────────
  mixtec_codices_expanded:     'mesoamerican_codices_expanded',
  aztec_codices_expanded:      'mesoamerican_codices_expanded',
  maya_codices_expanded:       'mesoamerican_codices_expanded',

  // ── Buddhist manuscript keys → religion / region parents ─────────────────
  korean_buddhist_expanded:    'buddhist',
  chinese_buddhist:            'buddhist',
  mongolian_buddhist:          'buddhist',
  japanese_nara_ehon:          'japanese',
  tibetan_pecha_expanded:      'himalayan',
  burmese_parabaik_expanded:   'southeast_asian',
  thai_khoi:                   'southeast_asian',
  cambodian_palm_leaf:         'southeast_asian',
  javanese_lontar:             'southeast_asian',
  balinese_lontar:             'southeast_asian',
  filipino_baybayin:           'southeast_asian',

  // ── Print technique / series → umbrella or master prints ────────────────
  aquatint_expanded:           'printmaking_techniques',
  mezzotint_expanded:          'printmaking_techniques',
  screen_printing:             'printmaking_techniques',
  linocut:                     'printmaking_techniques',
  etching_revival:             'engraving',
  emblem:                      'engraving',
  lithography:                 'printmaking_techniques',

  // ── Aegean-adjacent ancient cultures → Greek umbrella ───────────────────
  lydian:                      'ancient_greek',
  phrygian:                    'ancient_greek',

  // ── South Arabian → Near Eastern umbrella ─────────────────────────────────
  sabean:                      'mesopotamian',

  // ── Korean Silla → Three Kingdoms bucket ────────────────────────────────
  silla:                       'three_kingdoms_korea',

  // ── Southwest archaeology → broader regions ─────────────────────────────
  hohokam:                     'north_american',

  // ── Pacific micro-islands → Polynesian / Micronesian parents ────────────
  tuvalu:                      'polynesian',
  kiribati:                    'polynesian',
  cook_islands:                'polynesian',
  austral_islands:             'polynesian',
  gambier_islands:             'polynesian',
  marshall_islands:            'micronesian',

  // ── Specialty medical illustration → anatomical umbrella ─────────────────
  psychiatric_illustration:    'anatomy',
  forensic_illustration:       'anatomy',
  epidemiological_illustration:'anatomy',
  pharmaceutical_illustration: 'anatomy',
  dental_illustration:         'anatomy',
  veterinary_illustration:     'anatomy',

  // ── Ritual / media thin themes → adjacent parents ────────────────────────
  sound_art:                   'performance_art',
  // Keep film/ephemera separate: merging it into Surrealism pollutes query terms with template noise
  // ("ceramic vessel surrealist film", etc.) and slows artwork discovery.
  surrealist_film:             'performance_art',
  experimental_film:           'performance_art',
  animation:                   'performance_art',

  // ── Islamic regional art → single Islamic Art parent ─────────────────────
  ottoman_art:                 'islamic',
  safavid_art:                 'islamic',
  andalusian_moorish:          'islamic',
  mamluk_art:                  'islamic',

  // ── Mythology & symbolism thin splits → stronger parents ────────────────
  labyrinth_symbolism:       'allegory',
  seven_deadly_sins:         'vanitas',
  apocalypse_eschatology:      'mythology',

  // ── African archaeology micro-cultures → regional art parents ───────────
  bangwa:                      'west_african',
  koma:                        'west_african',
  tellem:                      'central_african',
  lydenburg:                   'west_african',
  bura:                        'west_african',
  sao:                         'west_african',
  sokoto:                      'west_african',
  djenne:                      'west_african',

  // ── Batch 4a: East / Southeast Asia → regional parents ─────────────────
  uyghur:                      'central_asian',
  tangut:                      'chinese',
  nanzhao:                     'chinese',
  khitai:                      'chinese',
  jurchen:                     'chinese',
  khmer:                       'southeast_asian',
  champa:                      'southeast_asian',
  dai_viet:                    'southeast_asian',
  javanese:                    'southeast_asian',

  // ── Batch 4b: African archaeology (West Africa vs Central & Southern) ─
  igbo_ukwu:                   'west_african',
  mapungubwe:                  'central_african',
  zimbabwe:                    'central_african',

  // ── Batch 4c: Andean / northern South America thin cultures ────────────
  tumaco:                      'andean',
  calima:                      'andean',
  quimbaya:                    'andean',
  tairona:                     'andean',
  san_agustin:                 'andean',
  chancay:                     'andean',
  diaguita:                    'andean',

  // ── Batch 4d: Pacific → Polynesian / Micronesian ───────────────────────
  fijian:                      'polynesian',
  lapita:                      'polynesian',
  chamorro_expanded:           'micronesian',

  // ── Batch 4e: Abrahamic & Eastern micro-traditions ───────────────────────
  samaritan:                   'jewish',
  mandaean:                    'jewish',
  yazidi:                      'islamic',
  cao_dai:                     'southeast_asian',
  tenrikyo:                    'shinto',
  druze:                       'islamic',
  rastafari:                   'diaspora',
  alevi:                       'sufi',
  bon_expanded:                'himalayan',
  zoroastrian_expanded:        'persian',
  manichaean_expanded:         'gnostic',

  // ── Batch 4f: Esoteric consolidation ────────────────────────────────────
  alchemy_world:               'alchemy',
  natural_magic:               'hermetic',
  demonology:                  'grimoires',

  // ── Batch 4i: Natural history niches → Zoological ─────────────────────
  entomology_expanded:         'zoological',
  ornithology_expanded:        'zoological',
  ichthyology:                 'zoological',
  herpetology:                 'zoological',
  marine_biology:              'zoological',

  // ── Batch 4l: Photography ───────────────────────────────────────────────

  // ── Batch 4m: Portraiture & landscape satellites ────────────────────────
  royal_portraiture:           'historical_portraiture',
  veduta:                      'landscape_painting',
  garden_illustration:         'landscape_painting',

  // ── Batch 4n: Architecture & caricature & costume ────────────────────────
  art_nouveau_architecture:    'art_nouveau',
  social_caricature:           'political_caricature',
  theatrical_costume:          'historical_fashion',

  // ── Batch 4o: Travel & exploration → maps / Orientalism ──────────────────
  voyage_illustration:         'maps',
  ethnographic_illustration:   'orientalism',
  colonial_imagery:            'orientalism',
  orientalist_art:             'orientalism',

  // ── Batch 4p: Ancient world thin splits ─────────────────────────────────
  indo_greek:                  'kushan',
  parthian:                    'persian',

  // ── UI streamlining batch (see docs/THEME-UI-MERGE-CHECKLIST.md) ─────────────
  hawaiian_expanded: 'polynesian',
  marquesas_expanded: 'polynesian',
  rapa_nui_expanded: 'polynesian',
  maori_expanded: 'polynesian',
  heian: 'japanese',
  kamakura: 'japanese',
  momoyama: 'japanese',
  edo: 'japanese',
  early_japanese: 'japanese',
  three_kingdoms_korea: 'korean',
  sogdian: 'central_asian',
  hunnic: 'eurasian_steppe',
  scythian: 'eurasian_steppe',
  nabataean: 'mesopotamian',
  urartian: 'mesopotamian',
  kushan: 'persian',
  greco_bactrian: 'ancient_greek',
  minoan: 'ancient_greek',
  armenian_expanded: 'byzantine',
  coptic_expanded: 'byzantine',
  syriac_expanded: 'byzantine',
  ethiopian_expanded: 'byzantine',
  gothic_expanded: 'medieval',
  romanesque_expanded: 'medieval',
  international_gothic: 'medieval',
  insular: 'medieval',
  migration_period: 'medieval',
  ottonian: 'medieval',
  viking_expanded: 'norse',
  benin_kingdom: 'west_african',
  yoruba_art: 'west_african',
  asante_akan: 'west_african',
  kongo_kingdom: 'central_african',
  palo: 'diaspora',
  afam_vernacular: 'diaspora',
  valdivia: 'andean',
  mapuche: 'amazonian',
  guarani: 'amazonian',
  taino: 'caribbean_spirit',
  anthroposophy: 'theosophy',
  martinism: 'theosophy',
  filipino_folk_catholicism: 'southeast_asian',
  church_of_satan: 'ceremonial',
  mormon: 'saints',
  haggadah: 'hebrew_manuscripts',
  ketubah: 'hebrew_manuscripts',
  african_mythology: 'mythology',
  celtic_mythology: 'mythology',
  chinese_mythology: 'mythology',
  egyptian_mythology: 'mythology',
  hindu_mythology: 'mythology',
  japanese_mythology: 'mythology',
  mesoamerican_mythology: 'mythology',
  mesopotamian_mythology: 'mythology',
  norse_mythology: 'mythology',
  slavic_mythology: 'mythology',
  paradise_garden: 'allegory',
  hero_journey: 'allegory',
  cosmological_diagrams: 'sacred_geometry',
  tree_of_life: 'sun_moon_art',
  ballet_design: 'ritual',
  opera_design: 'ritual',
  theatre_design: 'ritual',
  festival_design: 'ritual',
  coronation_ceremony: 'ritual',
  wedding_celebration: 'ritual',
  processional_arts: 'ritual',
  funeral_decoration: 'ritual',
  fireworks_display: 'ritual',
  scandinavian_symbolism: 'symbolism',
  polish_symbolism: 'symbolism',
  czech_symbolism: 'symbolism',
  hungarian_symbolism: 'symbolism',
  romanian_modernism: 'expressionism',
  fauvism: 'expressionism',
  group_of_seven: 'landscape_painting',
  heidelberg: 'landscape_painting',
  brazilian_modernism: 'mexican_muralism',
  high_renaissance: 'early_renaissance',
  mannerism: 'baroque_expanded',
  academic: 'neoclassicism',
  rococo: 'romantic',
  socialist_realism: 'realism',
  futurism: 'cubism',
  de_stijl: 'bauhaus',
  constructivism: 'bauhaus',
  color_field: 'abstract_expressionism',
  minimalism: 'abstract_expressionism',
  installation_art: 'conceptual_art',
  land_art: 'conceptual_art',
  arte_povera: 'conceptual_art',
  fluxus: 'conceptual_art',
  pop_art: 'postmodernism',
  digital_art: 'postmodernism',
  // Dada is adjacent but merging it into Surrealism causes many non-surrealist posters/catalogs to dominate
  // early term picks. Keep it as its own theme.
  // dada: 'surrealism_expanded',
  ethnographic_photography: 'documentary_photography',
  daguerreotype: 'pictorialist_photography',
  photomontage: 'pictorialist_photography',
};

module.exports = { MERGE_INTO };
