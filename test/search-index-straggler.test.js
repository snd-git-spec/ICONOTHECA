'use strict';

const test = require('node:test');
const assert = require('node:assert');

test('doSearch: thin sectionQuick run invokes mandatory stragglers', async () => {
  const sourcesPath = require.resolve('../src/sources');
  const phasePlanPath = require.resolve('../src/search/phases/search-phase-plan');
  const wavePath = require.resolve('../src/search/phases/saturation/wave');
  const preCatPath = require.resolve('../src/search/phases/saturation/pre-cat');
  const postCatPath = require.resolve('../src/search/phases/saturation/post-cat');
  const indexPath = require.resolve('../src/search/index');

  const sources = require(sourcesPath);
  const phasePlan = require(phasePlanPath);
  const wave = require(wavePath);
  const preCat = require(preCatPath);
  const postCat = require(postCatPath);

  const originalSources = {};
  const sourceKeys = [
    'fetchMet', 'fetchChicago', 'fetchCleveland', 'fetchHarvard', 'fetchWellcome', 'fetchRijks',
    'fetchWikimedia', 'fetchWikimediaCategory', 'fetchMfa', 'fetchDPLA', 'fetchNGA', 'fetchEuropeana',
    'fetchWalters', 'fetchBHL', 'fetchFlickrCommons', 'fetchSmithsonian', 'fetchMIA', 'fetchSMK',
    'fetchDigitalNZ', 'fetchScienceHistory', 'fetchPolona', 'fetchGallica', 'fetchTePapa', 'fetchBSB', 'fetchFinna',
    'fetchRISD', 'fetchOpenverse', 'fetchInternetArchive'
  ];

  sourceKeys.forEach((key) => {
    originalSources[key] = sources[key];
    sources[key] = async function stubFetcher() { return []; };
  });

  const originalShuffle = sources.shuffle;
  const originalSetBulkDesperateRelax = sources.setBulkDesperateRelax;
  const originalSetApiDebugSink = sources.setApiDebugSink;
  const originalClearApiDebugSink = sources.clearApiDebugSink;
  sources.shuffle = function(arr) { return arr; };
  sources.setBulkDesperateRelax = function() {};
  sources.setApiDebugSink = function() {};
  sources.clearApiDebugSink = function() {};

  const originalRunSeedPhase = phasePlan.runSeedPhase;
  const originalRunFillPhase = phasePlan.runFillPhase;
  const originalRunTopUpPhase = phasePlan.runTopUpPhase;
  phasePlan.runSeedPhase = async function() { return false; };
  phasePlan.runFillPhase = async function() { return false; };
  phasePlan.runTopUpPhase = async function() { return false; };

  const originalRunSaturationPreCatPhases = preCat.runSaturationPreCatPhases;
  const originalRunSaturationPostCatPhases = postCat.runSaturationPostCatPhases;
  preCat.runSaturationPreCatPhases = async function() { return null; };
  postCat.runSaturationPostCatPhases = async function() { return null; };

  let stragglerCalls = 0;
  const originalRunMandatoryStragglerWaves = wave.runMandatoryStragglerWaves;
  wave.runMandatoryStragglerWaves = async function() {
    stragglerCalls++;
    return 1;
  };

  delete require.cache[indexPath];

  try {
    const { doSearch } = require(indexPath);
    const out = await doSearch({
      themes: [
        'nubian',
        'west_african',
        'yoruba_art',
        'diaspora',
        'afam_vernacular',
        'palo',
        'kongo_kingdom',
        'benin_kingdom',
        'central_african',
        'asante_akan',
      ],
      count: 48,
      source: 'all',
    });

    assert.ok(stragglerCalls >= 1, 'expected thin sectionQuick run to invoke mandatory stragglers');
    assert.strictEqual(out.complete, false);
  } finally {
    delete require.cache[indexPath];

    sourceKeys.forEach((key) => {
      sources[key] = originalSources[key];
    });
    sources.shuffle = originalShuffle;
    sources.setBulkDesperateRelax = originalSetBulkDesperateRelax;
    sources.setApiDebugSink = originalSetApiDebugSink;
    sources.clearApiDebugSink = originalClearApiDebugSink;

    phasePlan.runSeedPhase = originalRunSeedPhase;
    phasePlan.runFillPhase = originalRunFillPhase;
    phasePlan.runTopUpPhase = originalRunTopUpPhase;
    preCat.runSaturationPreCatPhases = originalRunSaturationPreCatPhases;
    postCat.runSaturationPostCatPhases = originalRunSaturationPostCatPhases;
    wave.runMandatoryStragglerWaves = originalRunMandatoryStragglerWaves;
  }
});
