# Theme UI merge — exact checklist

Streamlines **228** visible themes toward **~130** by adding **`MERGE_INTO`** rows in `src/config/build-parts/merge-into.js`. Hidden keys remain in `THEMES`; their terms still apply when the parent is selected (`src/config/theme-term-pool.js`).

**Rule:** Each line is `childKey: 'parentKey',` — add under the appropriate comment block, alphabetically or next to related rows, without duplicating a child key elsewhere in `MERGE_INTO`.

---

## Preconditions

- [ ] Working tree clean enough to review a large diff
- [ ] Read `merge-into.js` header (no artist-name-only UI buttons; parents must stay coherent)

---

## A. Add every `MERGE_INTO` row (98 lines)

Check off each row when present in `merge-into.js`.

### A1. Pacific & Oceania → `polynesian` (4)

- [ ] `hawaiian_expanded` → `polynesian`
- [ ] `marquesas_expanded` → `polynesian`
- [ ] `rapa_nui_expanded` → `polynesian`
- [ ] `maori_expanded` → `polynesian`

### A2. Asian civilisations (9)

- [ ] `heian` → `japanese`
- [ ] `kamakura` → `japanese`
- [ ] `momoyama` → `japanese`
- [ ] `edo` → `japanese`
- [ ] `early_japanese` → `japanese`
- [ ] `three_kingdoms_korea` → `korean`
- [ ] `sogdian` → `central_asian`

### A3. Ancient & classical (8)

- [ ] `hunnic` → `eurasian_steppe`
- [ ] `scythian` → `eurasian_steppe`
- [ ] `nabataean` → `mesopotamian`
- [ ] `urartian` → `mesopotamian`
- [ ] `kushan` → `persian`
- [ ] `greco_bactrian` → `ancient_greek`
- [ ] `minoan` → `ancient_greek`

### A4. Abrahamic religions (11)

- [ ] `armenian_expanded` → `byzantine`
- [ ] `coptic_expanded` → `byzantine`
- [ ] `syriac_expanded` → `byzantine`
- [ ] `ethiopian_expanded` → `byzantine`
- [ ] `gothic_expanded` → `medieval`
- [ ] `romanesque_expanded` → `medieval`
- [ ] `international_gothic` → `medieval`
- [ ] `insular` → `medieval`
- [ ] `migration_period` → `medieval`
- [ ] `ottonian` → `medieval`
- [ ] `viking_expanded` → `norse`

### A5. African & diasporic (6)

- [ ] `benin_kingdom` → `west_african`
- [ ] `yoruba_art` → `west_african`
- [ ] `asante_akan` → `west_african`
- [ ] `kongo_kingdom` → `central_african`
- [ ] `palo` → `diaspora`
- [ ] `afam_vernacular` → `diaspora`

### A6. Indigenous Americas (4)

- [ ] `valdivia` → `andean`
- [ ] `mapuche` → `amazonian`
- [ ] `guarani` → `amazonian`
- [ ] `taino` → `caribbean_spirit`

### A7. Esoteric & occult (4)

- [ ] `anthroposophy` → `theosophy`
- [ ] `martinism` → `theosophy`
- [ ] `filipino_folk_catholicism` → `southeast_asian`
- [ ] `church_of_satan` → `ceremonial`

### A8. Eastern religions (1)

- [ ] `mormon` → `saints`

### A9. Manuscripts & books (2)

- [ ] `haggadah` → `hebrew_manuscripts`
- [ ] `ketubah` → `hebrew_manuscripts`

### A10. Mythology & symbolism (14)

- [ ] `african_mythology` → `mythology`
- [ ] `celtic_mythology` → `mythology`
- [ ] `chinese_mythology` → `mythology`
- [ ] `egyptian_mythology` → `mythology`
- [ ] `hindu_mythology` → `mythology`
- [ ] `japanese_mythology` → `mythology`
- [ ] `mesoamerican_mythology` → `mythology`
- [ ] `mesopotamian_mythology` → `mythology`
- [ ] `norse_mythology` → `mythology`
- [ ] `slavic_mythology` → `mythology`
- [ ] `paradise_garden` → `allegory`
- [ ] `hero_journey` → `allegory`
- [ ] `cosmological_diagrams` → `sacred_geometry`
- [ ] `tree_of_life` → `sun_moon_art`

### A11. Ritual & ephemera (9)

- [ ] `ballet_design` → `ritual`
- [ ] `opera_design` → `ritual`
- [ ] `theatre_design` → `ritual`
- [ ] `festival_design` → `ritual`
- [ ] `coronation_ceremony` → `ritual`
- [ ] `wedding_celebration` → `ritual`
- [ ] `processional_arts` → `ritual`
- [ ] `funeral_decoration` → `ritual`
- [ ] `fireworks_display` → `ritual`

### A12. Art historical (28)

- [ ] `scandinavian_symbolism` → `symbolism`
- [ ] `polish_symbolism` → `symbolism`
- [ ] `czech_symbolism` → `symbolism`
- [ ] `hungarian_symbolism` → `symbolism`
- [ ] `romanian_modernism` → `expressionism`
- [ ] `fauvism` → `expressionism`
- [ ] `group_of_seven` → `landscape_painting`
- [ ] `heidelberg` → `landscape_painting`
- [ ] `brazilian_modernism` → `mexican_muralism`
- [ ] `high_renaissance` → `early_renaissance`
- [ ] `mannerism` → `baroque_expanded`
- [ ] `academic` → `neoclassicism`
- [ ] `rococo` → `romantic`
- [ ] `socialist_realism` → `realism`
- [ ] `futurism` → `cubism`
- [ ] `de_stijl` → `bauhaus`
- [ ] `constructivism` → `bauhaus`
- [ ] `color_field` → `abstract_expressionism`
- [ ] `minimalism` → `abstract_expressionism`
- [ ] `installation_art` → `conceptual_art`
- [ ] `land_art` → `conceptual_art`
- [ ] `arte_povera` → `conceptual_art`
- [ ] `fluxus` → `conceptual_art`
- [ ] `pop_art` → `postmodernism`
- [ ] `digital_art` → `postmodernism`
- [ ] `dada` → `surrealism_expanded`

### A13. Photography (3)

- [ ] `ethnographic_photography` → `documentary_photography`
- [ ] `daguerreotype` → `pictorialist_photography`
- [ ] `photomontage` → `pictorialist_photography`

---

## B. Build and regenerate UI

- [ ] Run `node build-themes.js` (updates `src/config/themes.js`, `public/themes-snippet.html`, `public/index.html`)
- [ ] Confirm no Node errors or duplicate-key warnings

---

## C. Verify counts

From repo root:

```bash
node -e "const {MERGE_INTO}=require('./src/config/build-parts/merge-into.js');const {THEMES}=require('./src/config/themes.js');const v=Object.keys(THEMES).filter(k=>!MERGE_INTO[k]).length;console.log('Visible:',v,'MERGE_INTO rows:',Object.keys(MERGE_INTO).length);"
```

- [ ] **Visible** themes ≈ **130** (228 − 98), subject to any keys already non-visible
- [ ] Spot-check **3 parents** with large fan-in (e.g. `mythology`, `ritual`, `symbolism`) — search still draws terms from merged children

---

## D. Follow-ups (recommended)

- [ ] Search `public/index.html` (and any copy e.g. `arcane-image-agent.html`) for `BUNDLES` / theme presets — replace hidden child keys with parent keys where it improves clarity
- [ ] If relevance drifts on heavy merges, adjust `src/config/build-parts/must-match-overrides.js` for affected **parents**
- [ ] Run tests: `npm test` or project test script; at minimum `test/theme-term-pool.test.js` if present

---

## E. Optional / review items (not in the 98 above)

Do only if you want stricter UI or different semantics.

- [ ] Keep **`ethiopian_expanded`** visible: **omit** the row `ethiopian_expanded` → `byzantine` and merge only Armenian/Coptic/Syriac into `byzantine`
- [ ] Merge **`video_art`** → **`performance_art`** (one fewer contemporary media button)
- [ ] Merge **`flemish_baroque`** → **`dutch_golden_age`** (optional −1 in Portraiture / genre section)
- [ ] Collapse all **Photography** into a single parent key (would require a dedicated umbrella key in CSV/build, not just `MERGE_INTO`)

---

## F. Copy-paste block (raw `MERGE_INTO` lines)

Paste into `merge-into.js` inside the `MERGE_INTO` object (merge with existing entries; **do not** duplicate keys).

```js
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
  dada: 'surrealism_expanded',
  ethnographic_photography: 'documentary_photography',
  daguerreotype: 'pictorialist_photography',
  photomontage: 'pictorialist_photography',
```

---

## Transitive merges

Existing rows such as `sarmatian` → `scythian` remain valid: after adding `scythian` → `eurasian_steppe`, `mergeRoot('sarmatian')` resolves to `eurasian_steppe`. Same for `indo_greek` → `kushan` once `kushan` → `persian` exists.
