# Theme audit — highest risk (singular-search focus)

Run `node build-themes.js` then `node scripts/audit-per-theme-term-counts.js`.

## Top 40 by riskScore

| key | group | merged | mm | wiki | risk |
|-----|-------|--------|----|----|------|
| abakua | AFRICAN & DIASPORIC | 200 | 4 | n | 65 |
| aboriginal | PACIFIC & OCEANIA | 200 | 41 | y | 0 |
| aboriginal_expanded | PACIFIC & OCEANIA | 200 | 4 | n | 65 |
| abstract_expressionism | ART HISTORICAL | 200 | 4 | n | 65 |
| academic | ART HISTORICAL | 200 | 11 | n | 20 |
| ad_reinhardt | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| afam_vernacular | AFRICAN & DIASPORIC | 200 | 4 | n | 65 |
| african_mythology | MYTHOLOGY & SYMBOLISM | 200 | 29 | n | 9 |
| afro_brazilian | FOLK MAGIC & SHAMANISM | 200 | 14 | n | 18 |
| agnes_martin_spiritual | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| alchemy | ESOTERIC & OCCULT | 521 | 28 | y | 5 |
| alchemy_byzantine | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| alchemy_chinese | ESOTERIC & OCCULT | 200 | 3 | n | 67 |
| alchemy_indian | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| alchemy_islamic | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| alchemy_women | ESOTERIC & OCCULT | 200 | 11 | n | 20 |
| alchemy_world | ESOTERIC & OCCULT | 200 | 10 | n | 22 |
| alevi | EASTERN RELIGIONS | 200 | 4 | n | 65 |
| allegory | MYTHOLOGY & SYMBOLISM | 273 | 27 | n | 9 |
| amazonian | INDIGENOUS AMERICAS | 200 | 41 | y | 0 |
| amazonian_expanded | INDIGENOUS AMERICAS | 200 | 4 | n | 65 |
| anatomy | NATURAL & SCIENTIFIC | 293 | 34 | y | 5 |
| ancestral_pueblo | INDIGENOUS AMERICAS | 200 | 4 | n | 65 |
| ancient_egypt | ANCIENT & CLASSICAL | 417 | 62 | n | 4 |
| ancient_greek | ANCIENT & CLASSICAL | 253 | 53 | n | 4 |
| ancient_roman | ANCIENT & CLASSICAL | 200 | 46 | n | 4 |
| andalusian_moorish | WORLD RELIGIONS & SPIRITUAL TRADITIONS | 200 | 6 | n | 44 |
| andean | INDIGENOUS AMERICAS | 200 | 39 | n | 4 |
| andean_expanded | INDIGENOUS AMERICAS | 200 | 4 | n | 65 |
| andean_folk_catholicism | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| animation | RITUAL & EPHEMERA | 200 | 4 | n | 65 |
| anthroposophy | ESOTERIC & OCCULT | 200 | 10 | n | 22 |
| anthroposophy_expanded | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| apocalypse | MANUSCRIPTS & BOOKS | 200 | 17 | y | 14 |
| apocalypse_eschatology | MYTHOLOGY & SYMBOLISM | 200 | 24 | n | 9 |
| appalachian_folk | ESOTERIC & OCCULT | 200 | 4 | n | 65 |
| aquatint_expanded | PRINTS & GRAPHICS | 200 | 3 | n | 67 |
| arara | AFRICAN & DIASPORIC | 200 | 4 | n | 65 |
| architectural_drawing | ARCHITECTURE & DECORATIVE ARTS | 200 | 5 | n | 46 |
| armenian_expanded | ABRAHAMIC RELIGIONS | 200 | 4 | n | 65 |

## Groups by average risk (higher = prioritize family batch fixes)

- RITUAL & EPHEMERA	themes=20	avgRisk=62.0	maxRisk=65
- PRINTS & GRAPHICS	themes=29	avgRisk=60.6	maxRisk=67
- MANUSCRIPTS & BOOKS	themes=29	avgRisk=55.8	maxRisk=67
- PORTRAITURE, LANDSCAPE & GENRE	themes=8	avgRisk=55.5	maxRisk=65
- INDIGENOUS AMERICAS	themes=28	avgRisk=52.4	maxRisk=69
- FASHION & COSTUME	themes=3	avgRisk=51.7	maxRisk=65
- WORLD RELIGIONS & SPIRITUAL TRADITIONS	themes=4	avgRisk=51.3	maxRisk=71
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
- ASIAN CIVILISATIONS	themes=37	avgRisk=37.5	maxRisk=65
- TRAVEL & EXPLORATION	themes=4	avgRisk=35.0	maxRisk=46
- FOLK MAGIC & SHAMANISM	themes=5	avgRisk=14.4	maxRisk=18
- MYTHOLOGY & SYMBOLISM	themes=30	avgRisk=7.8	maxRisk=18
