# Theme audit — highest risk (singular-search focus)

Run `node build-themes.js` then `node scripts/audit-per-theme-term-counts.js`.

## Top 40 by riskScore

| key | group | merged | mm | wiki | risk |
|-----|-------|--------|----|----|------|
| abakua | AFRICAN & DIASPORIC | 261 | 4 | n | 65 |
| aboriginal | PACIFIC & OCEANIA | 273 | 41 | y | 0 |
| aboriginal_expanded | PACIFIC & OCEANIA | 272 | 4 | n | 65 |
| abstract_expressionism | ART HISTORICAL | 273 | 4 | n | 65 |
| academic | ART HISTORICAL | 265 | 11 | n | 20 |
| ad_reinhardt | ESOTERIC & OCCULT | 270 | 4 | n | 65 |
| afam_vernacular | AFRICAN & DIASPORIC | 272 | 4 | n | 65 |
| african_mythology | MYTHOLOGY & SYMBOLISM | 264 | 29 | n | 9 |
| afro_brazilian | FOLK MAGIC & SHAMANISM | 269 | 14 | n | 18 |
| agnes_martin_spiritual | ESOTERIC & OCCULT | 263 | 4 | n | 65 |
| alchemy | ESOTERIC & OCCULT | 521 | 28 | y | 5 |
| alchemy_byzantine | ESOTERIC & OCCULT | 265 | 4 | n | 65 |
| alchemy_chinese | ESOTERIC & OCCULT | 988 | 3 | n | 67 |
| alchemy_indian | ESOTERIC & OCCULT | 756 | 4 | n | 65 |
| alchemy_islamic | ESOTERIC & OCCULT | 264 | 4 | n | 65 |
| alchemy_women | ESOTERIC & OCCULT | 260 | 11 | n | 20 |
| alchemy_world | ESOTERIC & OCCULT | 200 | 10 | n | 22 |
| alevi | EASTERN RELIGIONS | 592 | 4 | n | 65 |
| allegory | MYTHOLOGY & SYMBOLISM | 347 | 27 | n | 9 |
| amazonian | INDIGENOUS AMERICAS | 273 | 41 | y | 0 |
| amazonian_expanded | INDIGENOUS AMERICAS | 460 | 4 | n | 65 |
| anatomy | NATURAL & SCIENTIFIC | 751 | 34 | y | 5 |
| ancestral_pueblo | INDIGENOUS AMERICAS | 270 | 4 | n | 65 |
| ancient_egypt | ANCIENT & CLASSICAL | 794 | 62 | n | 4 |
| ancient_greek | ANCIENT & CLASSICAL | 556 | 53 | n | 4 |
| ancient_roman | ANCIENT & CLASSICAL | 1173 | 46 | n | 4 |
| andalusian_moorish | WORLD RELIGIONS & SPIRITUAL TRADITIONS | 268 | 6 | n | 44 |
| andean | INDIGENOUS AMERICAS | 273 | 39 | n | 4 |
| andean_expanded | INDIGENOUS AMERICAS | 267 | 4 | n | 65 |
| andean_folk_catholicism | ESOTERIC & OCCULT | 268 | 4 | n | 65 |
| animation | RITUAL & EPHEMERA | 269 | 4 | n | 65 |
| anthroposophy | ESOTERIC & OCCULT | 265 | 10 | n | 22 |
| anthroposophy_expanded | ESOTERIC & OCCULT | 848 | 4 | n | 65 |
| apocalypse | MANUSCRIPTS & BOOKS | 257 | 17 | y | 14 |
| apocalypse_eschatology | MYTHOLOGY & SYMBOLISM | 266 | 24 | n | 9 |
| appalachian_folk | ESOTERIC & OCCULT | 273 | 4 | n | 65 |
| aquatint_expanded | PRINTS & GRAPHICS | 273 | 3 | n | 67 |
| arara | AFRICAN & DIASPORIC | 261 | 4 | n | 65 |
| architectural_drawing | ARCHITECTURE & DECORATIVE ARTS | 266 | 5 | n | 46 |
| armenian_expanded | ABRAHAMIC RELIGIONS | 272 | 4 | n | 65 |

## Groups by average risk (higher = prioritize family batch fixes)

- RITUAL & EPHEMERA	themes=20	avgRisk=62.0	maxRisk=65
- PRINTS & GRAPHICS	themes=29	avgRisk=60.6	maxRisk=67
- MANUSCRIPTS & BOOKS	themes=29	avgRisk=55.8	maxRisk=67
- PORTRAITURE, LANDSCAPE & GENRE	themes=8	avgRisk=55.5	maxRisk=65
- INDIGENOUS AMERICAS	themes=28	avgRisk=52.4	maxRisk=69
- FASHION & COSTUME	themes=3	avgRisk=51.7	maxRisk=65
- ART HISTORICAL	themes=47	avgRisk=50.1	maxRisk=69
- NATURAL & SCIENTIFIC	themes=16	avgRisk=49.4	maxRisk=65
- AFRICAN & DIASPORIC	themes=32	avgRisk=48.7	maxRisk=67
- ESOTERIC & OCCULT	themes=87	avgRisk=48.7	maxRisk=69
- ABRAHAMIC RELIGIONS	themes=18	avgRisk=47.6	maxRisk=69
- WAR & MILITARY ART	themes=3	avgRisk=44.7	maxRisk=46
- CARICATURE, SATIRE & ILLUSTRATION	themes=4	avgRisk=44.0	maxRisk=44
- PACIFIC & OCEANIA	themes=28	avgRisk=42.6	maxRisk=69
- ARCHITECTURE & DECORATIVE ARTS	themes=5	avgRisk=42.4	maxRisk=46
- ANCIENT & CLASSICAL	themes=28	avgRisk=40.9	maxRisk=67
- PHOTOGRAPHY	themes=5	avgRisk=40.0	maxRisk=42
- EASTERN RELIGIONS	themes=19	avgRisk=38.4	maxRisk=69
- WORLD RELIGIONS & SPIRITUAL TRADITIONS	themes=4	avgRisk=38.0	maxRisk=46
- ASIAN CIVILISATIONS	themes=37	avgRisk=37.5	maxRisk=65
- TRAVEL & EXPLORATION	themes=4	avgRisk=35.0	maxRisk=46
- FOLK MAGIC & SHAMANISM	themes=5	avgRisk=14.4	maxRisk=18
- MYTHOLOGY & SYMBOLISM	themes=30	avgRisk=7.8	maxRisk=18
