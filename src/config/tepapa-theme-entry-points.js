'use strict';

/**
 * Te Papa API entry-point hints by ICONOTHECA theme key.
 * Tier 1 = strong museum fit (Pacific Cultures); Tier 2 = optional cross-collection use.
 * Query strings belong in fetchTePapa — these are routing hints only.
 */

/** @type {ReadonlySet<string>} All PACIFIC & OCEANIA group keys from themes.js */
var TE_PAPA_TIER1_THEME_KEYS = new Set([
  'aboriginal',
  'aboriginal_expanded',
  'austral_islands',
  'caroline_islands',
  'chamorro_expanded',
  'cook_islands',
  'fijian',
  'gambier_islands',
  'hawaiian_expanded',
  'kiribati',
  'kosrae',
  'lapita',
  'maori_expanded',
  'marquesas_expanded',
  'marshall_islands',
  'melanesian',
  'melanesian_expanded',
  'micronesian',
  'moriori',
  'niue',
  'palauan_expanded',
  'pohnpei',
  'polynesian',
  'polynesian_expanded',
  'rapa_nui_expanded',
  'tokelau',
  'tuvalu',
  'yapese',
]);

/**
 * Tier 2: may use Te Papa with a narrower or alternate base query; keep other archives primary.
 * value = short note for maintainers
 */
var TE_PAPA_TIER2_THEME_KEYS = {
  colonial_imagery: 'Pacific / NZ colonial-era prints and photographs',
  ethnographic_illustration: 'Expedition and ethnographic plates with Oceania relevance',
  voyage_illustration: 'Cook and Pacific voyage imagery',
  ethnographic_photography: 'NZ / Pacific ethnographic photography',
  documentary_photography: 'Some NZ / Pacific documentary holdings',
  sun_moon_art: 'Rare; only when Pacific iconography appears in record text',
};

function tepapaTierForTheme(themeKey) {
  if (!themeKey) return 0;
  if (TE_PAPA_TIER1_THEME_KEYS.has(themeKey)) return 1;
  if (Object.prototype.hasOwnProperty.call(TE_PAPA_TIER2_THEME_KEYS, themeKey)) return 2;
  return 0;
}

function tepapaShouldUsePacificCollectionBase(themeKey) {
  return tepapaTierForTheme(themeKey) === 1;
}

/** True only when at least one selected theme is tier 1 or 2 — use to omit `fetchTePapa` from default archive lists. */
function tepapaFetcherAllowedForThemeKeys(themeKeys) {
  if (!themeKeys || !themeKeys.length) return false;
  var i;
  for (i = 0; i < themeKeys.length; i++) {
    if (tepapaTierForTheme(themeKeys[i]) > 0) return true;
  }
  return false;
}

module.exports = {
  TE_PAPA_TIER1_THEME_KEYS,
  TE_PAPA_TIER2_THEME_KEYS,
  tepapaTierForTheme,
  tepapaShouldUsePacificCollectionBase,
  tepapaFetcherAllowedForThemeKeys,
};
