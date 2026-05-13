## Smithsonian routing audit (owning units)

- **Input**: Smithsonian Open Access owning-unit buckets (see [`Smithsonian/OpenAccess`](https://github.com/Smithsonian/OpenAccess)).
- **Goal**: improve speed + relevance by routing Smithsonian queries to the most likely units per theme.
- **Important constraint**: our current `fetchSmithsonian()` uses the public `DEMO_KEY` and does **not** support unit filtering today. This audit is the routing plan; execution requires either (a) an API key + unit filter support in the OpenAccess endpoint, or (b) an offline index built from the OpenAccess dump.

### Recommended default routing (unless overridden)

- **Tier 1 (art-first)**: `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`
- **Tier 2 (docs/archives)**: `SIL`, `SIA`, `AAA`, `NAA`, `CFCHFOLKLIFE`, `EEPA`
- **Avoid for most art themes**: `NMNHBOTANY`, `NMNHENTO`, `NMNHFISHES`, `NMNHBIRDS`, `NMNHHERPS`, `NMNHINV`, `NMNHMAMMALS`, `NZP`

### Group-level summary

- **ABRAHAMIC RELIGIONS** (18 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `armenian_expanded`, `byzantine`, `coptic_expanded`, `ethiopian_expanded`
- **AFRICAN & DIASPORIC** (32 themes) → usually start with `NMAfA`, `EEPA`, `SAAM`, `HMSG`. Sample: `abakua`, `afam_vernacular`, `arara`, `asante_akan`
- **ANCIENT & CLASSICAL** (28 themes) → usually start with `FSG`, `SAAM`, `NPG`. Sample: `ancient_egypt`, `ancient_greek`, `ancient_roman`, `celtic`
- **ARCHITECTURE & DECORATIVE ARTS** (5 themes) → usually start with `CHNDM`, `SAAM`, `NPG`. Sample: `architectural_drawing`, `art_nouveau_architecture`, `ceramics_pottery`, `islamic_architecture`
- **ART HISTORICAL** (51 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `abstract_expressionism`, `academic`, `art_deco`, `art_nouveau`
- **ASIAN CIVILISATIONS** (37 themes) → usually start with `FSG`, `NMAI`, `NMAfA`, `SAAM`, `CHNDM`, `SIL`. Sample: `asuka`, `bactrian`, `baekje`, `central_asian`
- **CARICATURE, SATIRE & ILLUSTRATION** (4 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `childrens_book_illustration`, `fairy_tale_illustration`, `political_caricature`, `social_caricature`
- **EASTERN RELIGIONS** (19 themes) → usually start with `FSG`, `NMAI`, `NMAfA`, `SAAM`, `CHNDM`, `SIL`. Sample: `alevi`, `bon_expanded`, `buddhist`, `buddhist_expanded`
- **ESOTERIC & OCCULT** (87 themes) → usually start with `SIL`, `SIA`, `SAAM`, `NPG`. Sample: `ad_reinhardt`, `agnes_martin_spiritual`, `alchemy`, `alchemy_byzantine`
- **FASHION & COSTUME** (3 themes) → usually start with `CHNDM`, `SAAM`, `NPG`. Sample: `historical_fashion`, `theatrical_costume`, `traditional_dress`
- **FOLK MAGIC & SHAMANISM** (5 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`, `NAA`. Sample: `afro_brazilian`, `caribbean_spirit`, `european_folk_magic`, `latin_american_folk_magic`
- **INDIGENOUS AMERICAS** (28 themes) → usually start with `NMAI`, `NAA`, `SAAM`. Sample: `amazonian`, `amazonian_expanded`, `ancestral_pueblo`, `andean`
- **MANUSCRIPTS & BOOKS** (29 themes) → usually start with `SIL`, `FSG`, `SAAM`, `CHNDM`, `NMAI`. Sample: `apocalypse`, `aztec_codices_expanded`, `balinese_lontar`, `bestiaries`
- **MYTHOLOGY & SYMBOLISM** (30 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`, `SIL`. Sample: `african_mythology`, `allegory`, `apocalypse_eschatology`, `celtic_mythology`
- **NATURAL & SCIENTIFIC** (16 themes) → usually start with `NMNH`, `NMNHANTHRO`, `NMNHPALEO`, `NMNHMINSCI`, `HAC`. Sample: `anatomy`, `botanical`, `dental_illustration`, `entomology_expanded`
- **PACIFIC & OCEANIA** (28 themes) → usually start with `NMAI`, `NAA`, `SAAM`. Sample: `aboriginal`, `aboriginal_expanded`, `austral_islands`, `caroline_islands`
- **PHOTOGRAPHY** (5 themes) → usually start with `EEPA`, `NPG`, `SAAM`. Sample: `daguerreotype`, `documentary_photography`, `ethnographic_photography`, `photomontage`
- **PORTRAITURE, LANDSCAPE & GENRE** (8 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `dutch_golden_age`, `flemish_baroque`, `garden_illustration`, `historical_portraiture`
- **PRINTS & GRAPHICS** (29 themes) → usually start with `SIL`, `FSG`, `SAAM`, `CHNDM`, `EEPA`, `NPG`. Sample: `aquatint_expanded`, `blake_series`, `callot_series`, `collotype`
- **RECURRING FORMS** (5 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `animals_in_art`, `games_sports`, `love_courtship`, `musical_instruments`
- **RITUAL & EPHEMERA** (19 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `animation`, `ballet_design`, `coronation_ceremony`, `early_cinema`
- **TRAVEL & EXPLORATION** (4 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `colonial_imagery`, `ethnographic_illustration`, `orientalist_art`, `voyage_illustration`
- **WAR & MILITARY ART** (3 themes) → usually start with `NMAH`, `NASM`, `SAAM`, `NPG`. Sample: `medieval_military`, `napoleonic_art`, `war_propaganda`
- **WORLD RELIGIONS & SPIRITUAL TRADITIONS** (4 themes) → usually start with `SAAM`, `NPG`, `HMSG`, `CHNDM`, `FSG`, `NMAfA`, `NMAI`. Sample: `andalusian_moorish`, `mamluk_art`, `ottoman_art`, `safavid_art`

### Per-theme routing table

| Theme key | Label | Group | Tier 1 units | Tier 2 units | Avoid units |
|---|---|---|---|---|---|
| `abakua` | Abakuá Secret Society | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `aboriginal` | Aboriginal & Pacific Islander | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `aboriginal_expanded` | Aboriginal | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `abstract_expressionism` | Abstract Expressionism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `academic` | Academic Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `ad_reinhardt` | Ad Reinhardt | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `afam_vernacular` | African American Vernacular | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `african_mythology` | African Mythology & Cosmology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `afro_brazilian` | Afro-Brazilian Traditions | FOLK MAGIC & SHAMANISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `agnes_martin_spiritual` | Agnes Martin Spiritual | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy` | Alchemy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy_byzantine` | Byzantine Alchemy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy_chinese` | Chinese Alchemy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy_indian` | Indian Alchemy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy_islamic` | Islamic Alchemy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy_women` | Women Alchemists | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alchemy_world` | Alchemy Across Cultures | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `alevi` | Alevi & Bektashi Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `allegory` | Allegory & Personification | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `amazonian` | Amazonian & Tropical Forest | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `amazonian_expanded` | Amazonian | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `anatomy` | Anatomical & Medical | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `ancestral_pueblo` | Ancestral Pueblo | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `ancient_egypt` | Ancient Egyptian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `ancient_greek` | Greek & Hellenistic | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `ancient_roman` | Roman Classical | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `andalusian_moorish` | Andalusian & Moorish Art | WORLD RELIGIONS & SPIRITUAL TRADITIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `andean` | Andean Civilisations | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `andean_expanded` | Andean | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `andean_folk_catholicism` | Andean Folk Catholicism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `animals_in_art` | Animals in Art | RECURRING FORMS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `animation` | Animation Art | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `anthroposophy` | Anthroposophy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `anthroposophy_expanded` | Anthroposophy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `apocalypse` | Apocalypse & Prophecy | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `apocalypse_eschatology` | Apocalypse & Eschatology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `appalachian_folk` | Appalachian Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `aquatint_expanded` | Aquatint | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `arara` | Arará Tradition | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `architectural_drawing` | Architectural Drawing & Design | ARCHITECTURE & DECORATIVE ARTS | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `armenian_expanded` | Armenian Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `art_deco` | Art Deco | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `art_nouveau` | Art Nouveau & Jugendstil | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `art_nouveau_architecture` | Art Nouveau Architecture | ARCHITECTURE & DECORATIVE ARTS | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `arte_povera` | Arte Povera | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `arts_crafts` | Arts & Crafts Movement | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `asante_akan` | Asante & Akan Art | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `astrology` | Astrology & Astronomical Art | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `astrology_electional` | Electional Astrology | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `astrology_horary` | Horary Astrology | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `astrology_indian` | Indian Astrology Jyotisha | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `astrology_medical` | Medical Astrology | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `astrology_mundane` | Mundane Astrology | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `astrology_tibetan` | Tibetan Astrology | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `asuka` | Asuka | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `austral_islands` | Austral Islands | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `aztec_codices_expanded` | Aztec Codices | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `bactrian` | Bactrian | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `baekje` | Baekje | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `balinese_lontar` | Balinese Lontar | MANUSCRIPTS & BOOKS | FSG SIL NMAI SAAM | SIA NAA | NZP |
| `balkan_folk_magic` | Balkan Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `ballet_design` | Ballet Design | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `bangwa` | Bangwa | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `barnett_newman` | Barnett Newman Spiritual | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `baroque_expanded` | Baroque | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `batuque` | Batuque Brazil | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `bauhaus` | Bauhaus | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `benin_kingdom` | Benin Kingdom Art | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `bestiaries` | Bestiaries & Herbals | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `blake_series` | Blake Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `bon_expanded` | Bon | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `botanical` | Botanical Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `brazilian_candomble_expanded` | Brazilian Candomblé | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `brazilian_modernism` | Brazilian Modernism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `brazilian_quimbanda` | Brazilian Quimbanda | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `brazilian_umbanda` | Brazilian Umbanda | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `buddhist` | Buddhist Art & Manuscript | EASTERN RELIGIONS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `buddhist_expanded` | Buddhist Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `bura` | Bura Culture | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `burmese_parabaik_expanded` | Burmese Parabaik | MANUSCRIPTS & BOOKS | FSG SIL NMAI SAAM | SIA NAA | NZP |
| `byzantine` | Byzantine & Orthodox Sacred | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `calima` | Calima | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `callot_series` | Callot Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `cambodian_palm_leaf` | Cambodian Palm Leaf Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `canseliet` | Canseliet | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `cao_dai` | Cao Dai | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `caribbean_spirit` | Caribbean & Diaspora Spirit Traditions | FOLK MAGIC & SHAMANISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `caroline_islands` | Caroline Islands | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `celtic` | Celtic & Gaulish | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `celtic_mythology` | Celtic & Arthurian Legend | MYTHOLOGY & SYMBOLISM | FSG SAAM NPG | SIL NAA | NZP |
| `central_african` | Central & Southern African | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `central_african_expanded` | Central African | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `central_asian` | Central Asian & Gandharan | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `ceramics_pottery` | Ceramics, Pottery & Earthenware | ARCHITECTURE & DECORATIVE ARTS | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `ceremonial` | Ceremonial Magic & Ritual | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `ceremonial_expanded` | Ceremonial Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `chamorro_expanded` | Chamorro | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `champa` | Champa Kingdom | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `chancay` | Chancay | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `chaos_magic` | Chaos Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `childrens_book_illustration` | Victorian & Edwardian Children's Books | CARICATURE, SATIRE & ILLUSTRATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `chinchorro` | Chinchorro | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `chinese` | Chinese Sacred & Taoist | ASIAN CIVILISATIONS | FSG SIL SAAM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `chinese_buddhist` | Chinese Buddhist Manuscripts | MANUSCRIPTS & BOOKS | FSG SIL SAAM | SIA AAA NAA NPG | NZP |
| `chinese_mythology` | Chinese Mythology & Legend | MYTHOLOGY & SYMBOLISM | FSG SIL SAAM |  |  |
| `chivalric` | Chivalric Romance & Arthurian | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `chorrera` | Chorrera | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `church_of_satan` | Church of Satan | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `ciboney` | Ciboney | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `collotype` | Collotype | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `colonial_imagery` | Colonial & Imperial Imagery | TRAVEL & EXPLORATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `color_field` | Color Field Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `conceptual_art` | Conceptual Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `constructivism` | Constructivism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `cook_islands` | Cook Islands | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `coptic_expanded` | Coptic Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `coronation_ceremony` | Coronation Ceremony | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `cosmological_diagrams` | Cosmological Diagrams & World Maps | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `cuban_santeria_expanded` | Cuban Santería | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `cubism` | Cubism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `czech_symbolism` | Czech Symbolism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `dada` | Dada Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `daguerreotype` | Daguerreotype & Early Photography | PHOTOGRAPHY | EEPA NPG SAAM | AAA SIA NMAI | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `dai_viet` | Dai Viet & Vietnam | ASIAN CIVILISATIONS | FSG SIL NMAI SAAM | SIA NAA | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `de_stijl` | De Stijl | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `demonology` | Demonology & Angelology | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `demonology_black_pullet` | Black Pullet | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `demonology_grand_grimoire` | Grand Grimoire | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `demonology_grimorium_verum` | Grimorium Verum | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `demonology_red_dragon` | Red Dragon | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `demonology_san_cipriano` | San Cipriano Grimoire | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `dental_illustration` | Dental Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `diaguita` | Diaguita | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `diaspora` | African Diaspora & Vodou | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `digital_art` | Digital Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `discordian` | Discordianism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `divination` | Divination & Tarot | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `djenne` | Djenne-Djenno | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `documentary_photography` | Documentary Photography | PHOTOGRAPHY | EEPA NPG SAAM | AAA SIA NMAI | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `dragon_serpent` | Dragons, Serpents & Beasts | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `druze` | Druze | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `durer_passion` | Dürer Passion Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `dutch_golden_age` | Dutch Golden Age Painting | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `early_cinema` | Early Cinema & Silent Film | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `early_japanese` | Early Japanese Art (Kofun–Nara) | ASIAN CIVILISATIONS | FSG SIL SAAM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `early_renaissance` | Early Renaissance | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `edo` | Edo | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `egyptian_mythology` | Egyptian Mythology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `eliphas_levi_expanded` | Eliphas Levi | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `emblem` | Emblem Books & Devices | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `emma_kunz` | Emma Kunz | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `engraving` | Master Prints & Engravings | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `enochian` | Enochian Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `ensor_series` | Ensor Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `entomology_expanded` | Entomology | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `ephemera` | Broadsides, Almanacs & Ephemera | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `epidemiological_illustration` | Epidemiological Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `etching_revival` | Etching Revival | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `ethiopian_expanded` | Ethiopian Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `ethnographic_illustration` | Ethnographic Illustration | TRAVEL & EXPLORATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `ethnographic_photography` | Ethnographic Photography | PHOTOGRAPHY | EEPA NPG SAAM | AAA SIA NMAI | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `etruscan` | Etruscan & Italic | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `eurasian_steppe` | Eurasian Steppe Cultures | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `european_folk_magic` | European Folk Magic & Witchcraft | FOLK MAGIC & SHAMANISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `evola` | Evola | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `experimental_film` | Experimental Film | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `expressionism` | Expressionist Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `faerie_art` | Fairy & Faerie Art | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `fairy_tale_illustration` | Fairy Tale & Folk Tale Illustration | CARICATURE, SATIRE & ILLUSTRATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `fauvism` | Fauvism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `festival_design` | Festival Design | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `fijian` | Fijian Art | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `filipino_baybayin` | Filipino Baybayin Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `filipino_folk_catholicism` | Filipino Folk Catholicism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `finnish_folk_magic_expanded` | Finnish Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `fireworks_display` | Fireworks Display | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `flaxman_series` | Flaxman Outline Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `flemish_baroque` | Flemish Baroque Painting | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `fluxus` | Fluxus Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `forensic_illustration` | Forensic Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `freemasonry` | Freemasonry & Fraternal Orders | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `fremont` | Fremont | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `fulcanelli` | Fulcanelli | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `funeral_decoration` | Funeral Decoration | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `funerary` | Funerary & Death Ritual Art | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `futurism` | Futurism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `gaga` | Gaga Dominican | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `gambier_islands` | Gambier Islands | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `games_sports` | Games & Sports | RECURRING FORMS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `garden_illustration` | Garden Design & Illustration | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `gaya` | Gaya Confederacy | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `genre_painting` | Genre Painting & Everyday Life | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `gnostic` | Gnosticism & Mystery Cults | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `goguryeo` | Goguryeo | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `golden_dawn_expanded` | Golden Dawn | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `golden_horde` | Golden Horde | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `gothic_expanded` | Gothic | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `goya_series_expanded` | Goya Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `great_goddess` | Great Goddess & Mother Deity | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `greco_bactrian` | Greco-Bactrian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `greek_folk_magic` | Greek Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NZP NMNHBOTANY NMNHENTO |
| `grimoires` | Grimoires & Magical Texts | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `group_of_seven` | Group of Seven | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `guarani` | Guarani | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `guatemalan_costumbre` | Guatemalan Costumbre | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `guenon` | Guénon | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `gullah_gullah` | Gullah Geechee | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `haggadah` | Haggadah Traditions | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `haitian_vodou_expanded` | Haitian Vodou | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `hawaiian_expanded` | Hawaiian | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `hebrew_manuscripts` | Hebrew Sacred Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `heian` | Heian | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `heidelberg` | Heidelberg School | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `heraldry` | Heraldry & Armorial | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `hermetic` | Hermeticism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `hero_journey` | Hero Myths & Heroic Labours | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `herpetology` | Reptile & Amphibian Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `high_renaissance` | High Renaissance | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `hilma_af_klint` | Hilma af Klint | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `himalayan` | Himalayan & Tibetan Buddhist | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `hindu` | Hindu Art & Iconography | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `hindu_expanded` | Hindu Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `hindu_mythology` | Hindu Mythology & Epic | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `historical_fashion` | Historical Fashion Plates | FASHION & COSTUME | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `historical_portraiture` | Historical Portraiture | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `hogarth_series` | Hogarth Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `hohokam` | Hohokam | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `hungarian_folk_magic` | Hungarian Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `hungarian_symbolism` | Hungarian Symbolism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `hunnic` | Hunnic Empire | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `ichthyology` | Fish Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `iconography` | Iconography & Symbolic Imagery | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `igbo_ukwu` | Igbo-Ukwu | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `impressionism` | Impressionism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `indo_greek` | Indo-Greek | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `installation_art` | Installation Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `insular` | Insular Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `international_gothic` | International Gothic | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `islamic` | Islamic Art & Manuscript | EASTERN RELIGIONS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `islamic_architecture` | Islamic Architecture | ARCHITECTURE & DECORATIVE ARTS | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `islamic_expanded` | Islamic Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `jain` | Jain Art & Manuscripts | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `jain_expanded` | Jain Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `japanese` | Japanese Woodblock & Art | ASIAN CIVILISATIONS | FSG SIL SAAM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `japanese_mythology` | Japanese Mythology & Yōkai | MYTHOLOGY & SYMBOLISM | FSG SIL SAAM |  |  |
| `japanese_nara_ehon` | Japanese Nara Ehon | MANUSCRIPTS & BOOKS | FSG SIL SAAM | SIA AAA NAA NPG | NZP |
| `javanese` | Javanese Classical | ASIAN CIVILISATIONS | FSG SIL NMAI SAAM | SIA NAA | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `javanese_lontar` | Javanese Lontar | MANUSCRIPTS & BOOKS | FSG SIL NMAI SAAM | SIA NAA | NZP |
| `jewish` | Jewish & Hebrew Manuscripts | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `jurchen` | Jurchen Jin | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `kabbalah` | Kabbalah & Jewish Mysticism | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `kamakura` | Kamakura | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `ketubah` | Ketubah Traditions | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `khazar` | Khazar Khanate | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `khitai` | Khitai Liao | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `khmer` | Khmer | ASIAN CIVILISATIONS | FSG SIL NMAI SAAM | SIA NAA | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `khotanese` | Khotanese | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `kiribati` | Kiribati | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `kish` | Kish Civilization | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `klinger_series` | Klinger Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `kofun` | Kofun | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `kollwitz_series` | Kollwitz Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `koma` | Koma Culture | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `kongo_kingdom` | Kongo Kingdom Art | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `korean` | Korean Art & Buddhism | ASIAN CIVILISATIONS | FSG SIL SAAM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `korean_buddhist_expanded` | Korean Buddhist Manuscripts | MANUSCRIPTS & BOOKS | FSG SIL SAAM | SIA AAA NAA NPG | NZP |
| `kosrae` | Kosrae | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `kushan` | Kushan Empire | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `labyrinth_symbolism` | Labyrinth & Maze | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `land_art` | Land Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `landscape_painting` | Landscape Painting | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `lao` | Lao Manuscript Art | ASIAN CIVILISATIONS | FSG SIL NMAI SAAM | SIA NAA | NZP |
| `lao_manuscript_expanded` | Lao Manuscript | MANUSCRIPTS & BOOKS | FSG SIL NMAI SAAM | SIA NAA | NZP |
| `lapita` | Lapita | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `latin_american_folk_magic` | Latin American Folk Magic | FOLK MAGIC & SHAMANISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `linocut` | Linocut | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `lithography` | Lithography & Chromolithography | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `louisiana_voodoo_expanded` | Louisiana Voodoo | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `love_courtship` | Love & Courtship | RECURRING FORMS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `lydenburg` | Lydenburg | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `lydian` | Lydian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `machalilla` | Machalilla | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `mamluk_art` | Mamluk Art & Manuscripts | WORLD RELIGIONS & SPIRITUAL TRADITIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `mandaean` | Mandaean Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `manichaean_expanded` | Manichaean | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `mannerism` | Mannerism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `manuscripts` | Illuminated Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `maori_expanded` | Maori | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `maps` | Antique Maps & Cartography | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `mapuche` | Mapuche | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `mapungubwe` | Mapungubwe | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `marine_biology` | Marine Biology Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `mark_rothko_spiritual` | Mark Rothko Spiritual | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `marquesas_expanded` | Marquesas | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `marshall_islands` | Marshall Islands | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `martinism` | Martinism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `maya_codices_expanded` | Maya Codices | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `medieval` | Western Medieval & Gothic | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `medieval_military` | Medieval Military & Tournament | WAR & MILITARY ART | NMAH NASM SAAM NPG | SIA |  |
| `megillah` | Megillah Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `melanesian` | Melanesian Art | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `melanesian_expanded` | Melanesian | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `mesoamerican` | Mesoamerican Civilisations | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `mesoamerican_codices_expanded` | Mesoamerican Codices | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `mesoamerican_expanded` | Mesoamerican | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `mesoamerican_mythology` | Mesoamerican Mythology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `mesopotamian` | Mesopotamian & Near Eastern | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `mesopotamian_mythology` | Mesopotamian Mythology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `metalwork_goldsmithing` | Metalwork & Goldsmithing | ARCHITECTURE & DECORATIVE ARTS | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `mexican_curanderismo` | Mexican Curanderismo | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `mexican_muralism` | Mexican Muralism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `mezzotint_expanded` | Mezzotint | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `micronesian` | Micronesian Art | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `migration_period` | Migration Period Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `mina` | Tambor de Mina | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `miniature_portrait` | Portrait Miniature | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `minimalism` | Minimalist Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `minoan` | Minoan & Mycenaean | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `mishneh_torah` | Mishneh Torah Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `mixtec_codices_expanded` | Mixtec Codices | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `mogollon` | Mogollon | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `momoyama` | Momoyama | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `mongolian_buddhist` | Mongolian Buddhist Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `mongolian_shamanism` | Mongolian Shamanism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `monotype` | Monotype | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `monsters` | Monsters, Mythical Beasts & Creatures | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `moriori` | Moriori | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `mormon` | Mormon Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `mughal` | Mughal & Indian Miniature | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `munch_series` | Munch Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `muromachi` | Muromachi | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `musical_instruments` | Musical Instruments | RECURRING FORMS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `mythology` | Classical Mythology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `nabataean` | Nabataean | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `nanzhao` | Nanzhao & Dali | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `napoleonic_art` | Napoleonic & 18th Century Warfare | WAR & MILITARY ART | NMAH NASM SAAM NPG | SIA |  |
| `nara` | Nara | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `natural_magic` | Natural Magic & Paracelsian | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `neoclassicism` | Neoclassical Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `niue` | Niue Art | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `norse` | Norse & Viking | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `norse_mythology` | Norse & Germanic Mythology | MYTHOLOGY & SYMBOLISM | FSG SAAM NPG | SIL NAA | NZP |
| `north_american` | North American Indigenous | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `north_american_expanded` | North American | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `north_american_folk_magic` | North American Folk Magic | FOLK MAGIC & SHAMANISM | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `nubian` | Nubian & Ethiopian | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `omoloko` | Omoloko Brazil | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `opera_design` | Opera Design | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `orientalism` | Orientalist Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `orientalist_art` | Orientalist Art & Photography | TRAVEL & EXPLORATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `ornithology_expanded` | Ornithology | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `oto` | Ordo Templi Orientis | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `ottoman_art` | Ottoman Art & Architecture | WORLD RELIGIONS & SPIRITUAL TRADITIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `ottonian` | Ottonian Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `ozark_folk` | Ozark Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `palauan_expanded` | Palauan | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `paleontology_expanded` | Paleontology | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `palo` | Palo Mayombe | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `papus_expanded` | Papus | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `paradise_garden` | Gardens of Paradise & Eden | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `parthian` | Parthian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `patayan` | Patayan | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `pecheneg` | Pecheneg & Cuman | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `pennsylvania_dutch` | Pennsylvania Dutch Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `performance_art` | Performance Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `performance_documentation` | Performance & Ritual Documentation | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `persian` | Persian & Zoroastrian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `peruvian_curanderismo` | Peruvian Curanderismo | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `pharmaceutical_illustration` | Pharmaceutical Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `photo_etching` | Photo-Etching | PRINTS & GRAPHICS | EEPA NPG SAAM | AAA SIA NMAI | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `photomontage` | Photomontage & Experimental Photography | PHOTOGRAPHY | EEPA NPG SAAM | AAA SIA NMAI | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `phrygian` | Phrygian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `pictorialist_photography` | Pictorialist Photography | PHOTOGRAPHY | EEPA NPG SAAM | AAA SIA NMAI | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `piranesi_series` | Piranesi Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `pohnpei` | Pohnpei | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `polish_symbolism` | Polish Symbolism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `political_caricature` | Political Caricature & Satire | CARICATURE, SATIRE & ILLUSTRATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `polynesian` | Polynesian & Pacific | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `polynesian_expanded` | Polynesian | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `pop_art` | Pop Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `post_impressionism` | Post-Impressionism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `postmodernism` | Postmodernism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `prehistoric` | Prehistoric & Cave Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `printmaking_techniques` | Historic Printmaking Techniques | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `processional_arts` | Processional Arts | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `psychiatric_illustration` | Psychiatric Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `quimbaya` | Quimbaya | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `rapa_nui_expanded` | Rapa Nui | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `rastafari` | Rastafarian Art | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `realism` | Realist Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `rembrandt_series` | Rembrandt Print Series | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `ritual` | Ritual, Sacrifice & Ceremony | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `rococo` | Rococo Art | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `romanesque_expanded` | Romanesque | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `romanian_folk_magic` | Romanian Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `romanian_modernism` | Romanian Modernism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `romantic` | Romantic & Sublime | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `rosicrucian` | Rosicrucian | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `royal_portraiture` | Royal & Aristocratic Portraiture | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `saami_shamanism_expanded` | Saami Shamanism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `sabean` | Sabean & Himyarite | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `sacred_geometry` | Sacred Geometry & Number | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `safavid_art` | Safavid & Persian Miniature | WORLD RELIGIONS & SPIRITUAL TRADITIONS | FSG SAAM NPG | SIL NAA | NZP |
| `saints` | Saints, Angels & Martyrs | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `samaritan` | Samaritan Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `san_agustin` | San Agustin | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `sao` | Sao Civilization | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `sarmatian` | Sarmatian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `scandinavian_symbolism` | Scandinavian Symbolism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `screen_printing` | Screen Printing | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `scythian` | Scythian & Sarmatian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `sefer_raziel` | Sefer Raziel | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `sefer_yetzirah` | Sefer Yetzirah | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `seven_deadly_sins` | Seven Deadly Sins & Virtues | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `shinto` | Shinto & Japanese Sacred | ASIAN CIVILISATIONS | FSG SIL SAAM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `siberian` | Siberian Nomad | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `siberian_shamanism_expanded` | Siberian Shamanism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `siddur` | Siddur & Machzor | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `sikh` | Sikh Art & Heritage | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `silla` | Silla | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `slavic` | Slavic Pre-Christian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `slavic_mythology` | Slavic & Folklore Mythology | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `social_caricature` | Social Caricature & Humour | CARICATURE, SATIRE & ILLUSTRATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `socialist_realism` | Socialist Realism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `soft_ground_etching` | Soft-Ground Etching | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `sogdian` | Sogdian | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `sokoto` | Sokoto Nok | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `sound_art` | Sound Art | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `southeast_asian` | Southeast Asian Art & Iconography | ASIAN CIVILISATIONS | FSG SIL NMAI SAAM | SIA NAA | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `spagyric` | Spagyric Art | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `spanish_golden_age` | Spanish Golden Age | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `steel_engraving` | Steel Engraving | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `stipple_engraving` | Stipple Engraving | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `sufi` | Sufi & Islamic Mystical | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `sun_moon_art` | Sun, Moon & Celestial Deities | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `surrealism_expanded` | Surrealism | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `surrealist_film` | Surrealist Film | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `symbolism` | Symbolism & Pre-Raphaelite | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `syriac_expanded` | Syriac Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `taino` | Taino | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `tairona` | Tairona | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `tamna` | Tamna | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `tangut` | Tangut Xixia | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `tellem` | Tellem | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `temple_of_set` | Temple of Set | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `tenrikyo` | Tenrikyo | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `textile` | Tapestry, Embroidery & Textile | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `thai_khoi` | Thai Khoi Manuscripts | MANUSCRIPTS & BOOKS | FSG SIL NMAI SAAM | SIA NAA | NZP |
| `theatre_design` | Theatre Design | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `theatrical_costume` | Theatrical & Masquerade Costume | FASHION & COSTUME | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `thelema_expanded` | Thelema | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `theosophy` | Theosophy & Occult Revival | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `theosophy_expanded` | Theosophy | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `three_kingdoms_korea` | Three Kingdoms Korea | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `tibetan_pecha_expanded` | Tibetan Pecha | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `tokelau` | Tokelau Art | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `tokharian` | Tokharian | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `traditional_dress` | Traditional & Ceremonial Dress | FASHION & COSTUME | CHNDM SAAM NPG | NMAH SIL AAA | NZP |
| `tree_of_life` | Tree of Life & World Tree | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `tumaco` | Tumaco La Tolita | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `tungusic_shamanism` | Tungusic Shamanism | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `tuvalu` | Tuvalu | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `underworld_mythology` | Underworld & Death Journey | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `urartian` | Urartian | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `uyghur` | Uyghur | ASIAN CIVILISATIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |
| `valdivia` | Valdivia | INDIGENOUS AMERICAS | NMAI NAA SAAM | SIL SIA NMAH | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `vanitas` | Vanitas & Memento Mori | MYTHOLOGY & SYMBOLISM | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `veduta` | Veduta & Topographical Views | PORTRAITURE, LANDSCAPE & GENRE | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `veterinary_illustration` | Veterinary Illustration | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `viking_expanded` | Viking Art | ABRAHAMIC RELIGIONS | FSG SAAM NPG | SIL NAA | NZP |
| `visionary` | Visionary & Surrealist | ART HISTORICAL | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `voyage_illustration` | Voyages & Natural History Expeditions | TRAVEL & EXPLORATION | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `war_propaganda` | WWI & WWII Poster & Propaganda | WAR & MILITARY ART | NMAH NASM SAAM NPG | SIA |  |
| `water_maritime` | Water & Maritime | RECURRING FORMS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `wedding_celebration` | Wedding Celebration | RITUAL & EPHEMERA | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `west_african` | West African Art | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `west_african_expanded` | West African | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `winti` | Winti Suriname | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `witchcraft` | Witchcraft & Folk Magic | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `witchcraft_celtic` | Celtic Traditional Witchcraft | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NZP NMNHBOTANY NMNHENTO |
| `witchcraft_finnish` | Finnish Noita | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `witchcraft_italian` | Italian Stregheria | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `witchcraft_portuguese` | Portuguese Bruxaria | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `witchcraft_scandinavian` | Scandinavian Trolldom | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `witchcraft_slavic` | Slavic Witchcraft | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `witchcraft_spanish` | Spanish Brujería | ESOTERIC & OCCULT | SIL SIA SAAM NPG | AAA NAA | NMNHBOTANY NMNHENTO NZP |
| `wood_engraving` | Wood Engraving | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `woodburytype` | Woodburytype | PRINTS & GRAPHICS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `xango` | Xangô Brazil | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `xiongnu` | Xiongnu & Steppe Nomads | ANCIENT & CLASSICAL | FSG SAAM NPG | SIL NAA | NZP |
| `yapese` | Yapese | PACIFIC & OCEANIA | NMAI NAA SAAM | SIL SIA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NZP |
| `yazidi` | Yazidi Sacred Art | ABRAHAMIC RELIGIONS | SAAM NPG HMSG CHNDM FSG NMAfA NMAI |  |  |
| `yoruba_art` | Yoruba Sacred Art | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `zimbabwe` | Great Zimbabwe | AFRICAN & DIASPORIC | NMAfA EEPA SAAM HMSG | NMAAHC NAA SIL | NMNHBOTANY NMNHENTO NMNHFISHES NMNHMINSCI NZP |
| `zohar` | Zohar Manuscripts | MANUSCRIPTS & BOOKS | SIL FSG SAAM CHNDM | SIA AAA NAA NPG | NZP |
| `zoological` | Zoological & Natural History | NATURAL & SCIENTIFIC | NMNH NMNHANTHRO NMNHPALEO NMNHMINSCI HAC | SIL SIA |  |
| `zoroastrian_expanded` | Zoroastrian | EASTERN RELIGIONS | FSG NMAI NMAfA SAAM CHNDM | SIL SIA NAA NMNHANTHRO | NMNHBOTANY NMNHENTO NMNHFISHES NMNHBIRDS NMNHHERPS NMNHINV NMNHMAMMALS NZP |

### Notes / gaps

- Some themes (esp. **very specific non-US civilisations**) may have sparse Smithsonian coverage; routing should still start with `FSG` / `SIL` for Asian manuscript-heavy themes.
- For **Natural & Scientific** themes we intentionally include NMNH sub-units; for art themes we avoid them.
- If/when we implement routing, we should run it in **ultraFocus** (single theme) first and fall back to broader Smithsonian units only if the pool stalls.
