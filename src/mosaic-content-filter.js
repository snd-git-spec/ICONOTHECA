'use strict';

/** Themes where map/cartographic imagery is intentional. */
var MOSAIC_MAP_ALLOWED_THEMES = {
  maps: true,
  cosmological_diagrams: true,
};

var MOSAIC_MAP_DEFER_THEMES = {
  maps: true,
  cosmological_diagrams: true,
};

/** Themes excluded from mosaic marathon queues (map-heavy editorial lanes). */
var MOSAIC_MAP_EXCLUDED_THEMES = {
  maps: true,
  cosmological_diagrams: true,
};

var MOSAIC_MAP_TERM_RE =
  /\b(cartographic|map\s+ornament|mappa\s*mundi|portolan|sea\s+chart|nautical\s+chart|topographic|survey\s+map|city\s+map|world\s+map|choropleth|planisphere|globe\s+gore|ordnance\s+survey|tithe\s+map|enclosure\s+map|atlas\s+of|historical\s+maps?|old\s+maps?|cartograph|geograph|\bcarte\b|\bkarte\b|ichnograph|bird.?s.?eye\s+view|celestial\s+chart|star\s+atlas|constellation\s+map|astronomical\s+chart|firmament\s+map|\bmaps?\b|chart\s+of\b|\batlas\b)/i;

var MOSAIC_MAP_ROW_RE =
  /\b(maps?|chart\s+of|atlas|cartograph|portolan|mappa\s*mundi|planisphere|mercator|ortelius|blaeu|hondius|jansson|visscher|sea\s+chart|nautical\s+chart|star\s+chart|sky\s+(?:map|chart)|world\s+map|city\s+map|topographic|choropleth|survey\s+map|globe\s+gore|ordnance\s+survey|historical\s+map|old\s+map|cartouche|compass\s+rose|wind\s+rose|navigation\s+chart|plan\s+de\b|plan\s+du\b|plan\s+des\b|plan\s+d['']|plan\s+of\s+the|plan\s+of\s+(?:town|city|port|parish|county|state|harbour|harbor|the\s+\w+)|plan\s+of\s+\w+|geograph|ichnograph|bird.?s.?eye|topograph|cadastr|\bcarte\b|\bkarte\b|\bkaart\b|\bkaert\b|\bcharte\b|\bpianta\b|plano\s+de\b|grundri[sß]+|ichnographie|carte\s+de|karte\s+von|mappa|tabula\s+(?:geograph|nova|terrae|mundi)|mappemonde|mappemondo|orbis\s+terrarum|typus\s+orbis|nova\s+orbis|chorographia|cosmographia|celestial\s+(?:map|chart|globe)|star\s+atlas|constellation\s+(?:map|chart)|astronomical\s+(?:map|chart|atlas)|uranometria|harmonia\s+macrocosmica|cellarius|firmament\s+chart)\b/i;

/** Filename-style cues before underscore→space normalisation. */
var MOSAIC_MAP_FILENAME_RE =
  /(?:^file:|\/|^)[^/]*(?:_map_|_maps_|_carte_|_karte_|_kaart_|_chart_|_atlas_|_planisphere_|_portolan_|_mappa_|_pianta_|_plano_)/i;

function mosaicThemeAllowsMaps(themeKey) {
  return !!MOSAIC_MAP_ALLOWED_THEMES[String(themeKey || '').trim()];
}

function mosaicThemeShouldDeferInQueue(themeKey) {
  return !!MOSAIC_MAP_DEFER_THEMES[String(themeKey || '').trim()];
}

function mosaicThemeExcludedFromMosaic(themeKey) {
  return !!MOSAIC_MAP_EXCLUDED_THEMES[String(themeKey || '').trim()];
}

function mosaicTermLooksMapHeavy(term) {
  return MOSAIC_MAP_TERM_RE.test(String(term || ''));
}

function mosaicRowTextBlob(w) {
  if (!w) return '';
  var rawTitle = String(w.title || '');
  var blob = (rawTitle + ' ' + (w.description || '') + ' ' + (w.source || '')).toLowerCase();
  if (MOSAIC_MAP_FILENAME_RE.test(rawTitle)) blob += ' _map_ filename';
  if (w._categoryBlob) blob += ' ' + String(w._categoryBlob).toLowerCase();
  return blob;
}

function mosaicRowLikelyMap(w, themeKey) {
  if (!w) return false;
  var tk = themeKey != null ? String(themeKey) : (w._theme ? String(w._theme) : '');
  if (mosaicThemeAllowsMaps(tk)) return false;
  var blob = mosaicRowTextBlob(w);
  if (!blob) return false;
  if (MOSAIC_MAP_ROW_RE.test(blob)) return true;
  if (/\b(category:maps|category:old maps|category:cartography|historical maps|topographic maps)\b/.test(blob)) {
    return true;
  }
  return false;
}

function mosaicShouldSkipMapRow(w, themeKey) {
  return mosaicRowLikelyMap(w, themeKey);
}

/** Filter batch API rows for mosaic (theme-aware). */
function mosaicFilterBatchRows(rows, themeKey) {
  if (!rows || !rows.length) return rows || [];
  if (mosaicThemeAllowsMaps(themeKey)) return rows;
  var out = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    if (!mosaicRowLikelyMap(rows[i], themeKey)) out.push(rows[i]);
  }
  return out;
}

module.exports = {
  MOSAIC_MAP_ALLOWED_THEMES,
  MOSAIC_MAP_DEFER_THEMES,
  MOSAIC_MAP_EXCLUDED_THEMES,
  mosaicThemeAllowsMaps,
  mosaicThemeShouldDeferInQueue,
  mosaicThemeExcludedFromMosaic,
  mosaicTermLooksMapHeavy,
  mosaicRowLikelyMap,
  mosaicShouldSkipMapRow,
  mosaicFilterBatchRows,
};
