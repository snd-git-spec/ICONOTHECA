'use strict';

function buildRiskPolicy(cfg) {
  var profile = cfg.riskProfile || 'default_multi';
  var dryTier = 'balanced';
  var closeEnoughRatio = 1;
  var stragglerThemeCap = null;

  if (profile === 'single_archive') {
    dryTier = 'patient';
  } else if (profile === 'ultra_focus_wide' || profile === 'micro_focus_wide') {
    dryTier = 'balanced';
  } else if (profile === 'very_few_multi') {
    // N=3 × all archives: same few-multi pathology as few_multi_wide (Flickr-heavy grids if aggressive).
    dryTier = 'balanced';
  } else if (profile === 'few_multi_wide') {
    // 4–8 themes × all archives: "aggressive" dry caps + hard skip starved slow museums while Flickr/Europeana
    // filled the pool — grids looked single-source despite rich theme vocab.
    dryTier = 'balanced';
  } else if (profile === 'section_quick') {
    dryTier = 'section_tight';
  } else if (profile === 'bulk_recall') {
    dryTier = 'bulk';
    closeEnoughRatio = 0.96;
    stragglerThemeCap = cfg.count >= 48 ? null : 24;
  }

  return {
    profile: profile,
    hardCeilingMs: cfg.hardCeilingMs || cfg.uxSearchWallMs,
    dryTier: dryTier,
    closeEnoughRatio: closeEnoughRatio,
    stragglerThemeCap: stragglerThemeCap,
    p2TailMs: cfg.sectionQuick ? 36000 : (cfg.singleArchive ? 16000 : 70000),
    discoverFastWaveEnabled: !cfg.continuation && !cfg.singleArchive && cfg.N >= 1,
    bootstrapEnabled:
      cfg.discoverProfile && cfg.discoverProfile.bootstrapEnabledOverride != null
        ? cfg.discoverProfile.bootstrapEnabledOverride
        : !cfg.continuation &&
          !cfg.singleArchive &&
          (cfg.bulkRecallMode ||
            cfg.sectionQuick ||
            cfg.fewMultiWide ||
            (cfg.ultraFocus && cfg.N >= 1) ||
            (cfg.fewThemes && cfg.N >= 2)),
    latticeEnabled: !!cfg.LATTICE_WAVES,
    preP1VocabEnabled: !!(cfg.bulkRecallMode && !cfg.singleArchive && cfg.N <= 14),
    labelSweepEnabled: !(cfg.bulkRecallMode && !cfg.singleArchive && cfg.N > 14),
    postP2BulkEnabled: !!(cfg.bulkRecallMode && !cfg.singleArchive),
    postLRDeepEnabled: !!(cfg.bulkRecallMode && !cfg.singleArchive),
  };
}

function getDryCaps(policy, fetcherName) {
  var tier = (policy && policy.dryTier) || 'balanced';
  var isWiki = fetcherName === 'fetchWikimedia' || fetcherName === 'fetchWikimediaCategory' || fetcherName === 'fetchMfa';

  if (tier === 'section_tight') {
    return { wiki: 4, other: 4, selected: isWiki ? 4 : 4 };
  }
  if (tier === 'aggressive') {
    return { wiki: 4, other: 4, selected: isWiki ? 4 : 4 };
  }
  if (tier === 'bulk') {
    return { wiki: 3, other: 2, selected: isWiki ? 3 : 2 };
  }
  if (tier === 'patient') {
    return { wiki: 6, other: 4, selected: isWiki ? 6 : 4 };
  }
  return { wiki: 6, other: 4, selected: isWiki ? 6 : 4 };
}

module.exports = {
  buildRiskPolicy,
  getDryCaps,
};
