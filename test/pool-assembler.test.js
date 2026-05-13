'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { PoolAssembler } = require('../src/search/pool/assembler');
const { cleanUrl } = require('../src/sources');

/** Deterministic: no reordering (stable tests). */
function shuffleNoop(arr) {
  return arr;
}

function row(source, theme, url) {
  return {
    source: source,
    _theme: theme,
    title: url,
    downloadUrl: url,
  };
}

function makeFakePool(initialBuckets) {
  var buckets = initialBuckets || {};
  var assemblyDirty = true;
  return {
    buckets: buckets,
    totalBuckets: function() {
      var s = 0;
      Object.keys(buckets).forEach(function(k) {
        if (buckets[k] && buckets[k].length) s += buckets[k].length;
      });
      return s;
    },
    isAssemblyCacheDirty: function() {
      return assemblyDirty;
    },
    markAssemblyCacheDirty: function() {
      assemblyDirty = true;
    },
    clearAssemblyCacheDirty: function() {
      assemblyDirty = false;
    },
  };
}

function baseCfg(overrides) {
  var t0 = Date.now() - 120000;
  return Object.assign({
    keys: ['t1', 't2'],
    count: 4,
    N: 2,
    singleArchive: false,
    bulkRecallMode: false,
    microFocus: false,
    fewThemes: false,
    sectionQuick: false,
    sourcesToQuery: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    searchT0: t0,
    allowWorkAbsoluteEnd: t0 + 86400000,
    shuffle: shuffleNoop,
    cleanUrl: cleanUrl,
  }, overrides);
}

test('empty buckets: assembleResults and satisfaction', () => {
  var pool = makeFakePool({});
  var a = new PoolAssembler(pool, baseCfg({ count: 6, N: 2 }));
  var out = a.assembleResults(6);
  assert.deepStrictEqual(out, []);
  assert.strictEqual(a.resultsSatisfied(out), false);
  var peek = a.peekAssemblyState();
  assert.strictEqual(peek.len, 0);
  assert.strictEqual(peek.sat, false);
  assert.strictEqual(peek.tb, 0);
});

test('single-archive single bucket: assembles and satisfies at count', () => {
  var pool = makeFakePool({
    Met: [
      row('Met', 't1', 'https://example.com/1'),
      row('Met', 't2', 'https://example.com/2'),
    ],
  });
  var a = new PoolAssembler(pool, baseCfg({
    singleArchive: true,
    sourcesToQuery: [{ name: 'fetchMet' }],
    count: 2,
    N: 1,
  }));
  var out = a.assembleResults(2);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(a.resultsSatisfied(out), true);
});

test('multi-archive: three distinct sources fills grid with diversity', () => {
  var pool = makeFakePool({
    Europeana: [row('Europeana', 't1', 'https://ex.com/e1')],
    Met: [row('Met', 't1', 'https://ex.com/m1')],
    Walters: [row('Walters', 't2', 'https://ex.com/w1')],
  });
  var a = new PoolAssembler(pool, baseCfg({
    count: 3,
    N: 2,
    singleArchive: false,
  }));
  var out = a.assembleResults(3);
  assert.strictEqual(out.length, 3);
  assert.strictEqual(a.distinctRecordSourcesInAssembly(out), 3);
  assert.strictEqual(a.resultsSatisfied(out), true);
});

test('peekAssemblyState matches fresh assembleResults + resultsSatisfied', () => {
  var pool = makeFakePool({
    A: [row('A', 't1', 'https://z.com/1')],
    B: [row('B', 't1', 'https://z.com/2')],
    C: [row('C', 't1', 'https://z.com/3')],
  });
  var cfg = baseCfg({ count: 3, N: 3 });
  var a = new PoolAssembler(pool, cfg);
  pool.markAssemblyCacheDirty();
  var peek = a.peekAssemblyState();
  var fresh = a.assembleResults(cfg.count);
  assert.strictEqual(peek.tb, pool.totalBuckets());
  assert.strictEqual(peek.len, fresh.length);
  assert.strictEqual(peek.sat, a.resultsSatisfied(fresh));
  if (peek.len < cfg.count) assert.strictEqual(peek.sat, false);
});

test('gridAssemblyFull and assembledShortOfCount', () => {
  var pool = makeFakePool({
    X: [row('X', 't1', 'https://x.com/1')],
  });
  var a = new PoolAssembler(pool, baseCfg({
    singleArchive: true,
    sourcesToQuery: [{ name: 'x' }],
    count: 5,
    N: 1,
  }));
  assert.strictEqual(a.gridAssemblyFull(), false);
  assert.strictEqual(a.assembledShortOfCount(), true);
});

test('sectionQuick N=23: ceil(N/2.5) bump caps at 8 museums (not 10)', () => {
  var pool = makeFakePool({});
  var sources = Array.from({ length: 24 }, (_, i) => ({ name: 'fetch' + i }));
  var a = new PoolAssembler(pool, baseCfg({
    count: 48,
    N: 23,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now(),
  }));
  assert.strictEqual(a.minDistinctSourcesForGrid(), 8);
});

test('sectionQuick N=23: minDistinct drops to 5 when only 5 bucket sources exist after ~40s', () => {
  var mk = function(src, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, 't1', 'https://ex.com/' + p + i));
    return out;
  };
  var pool = makeFakePool({
    A: mk('A', 10, 'a'),
    B: mk('B', 10, 'b'),
    C: mk('C', 10, 'c'),
    D: mk('D', 10, 'd'),
    E: mk('E', 10, 'e'),
  });
  var sources = Array.from({ length: 24 }, (_, i) => ({ name: 'fetch' + i }));
  var a = new PoolAssembler(pool, baseCfg({
    count: 48,
    N: 23,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 95000,
  }));
  assert.strictEqual(a.minDistinctSourcesForGrid(), 5);
});

test('sectionQuick N=17: after 15s minDistinct caps to bucket count so assembleResults can reach count', () => {
  function mk(src, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, 't' + (i % 17), 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    A: mk('A', 50, 'a'),
    B: mk('B', 50, 'b'),
    C: mk('C', 50, 'c'),
  });
  var sources = Array.from({ length: 24 }, (_, i) => ({ name: 'fetch' + i }));
  var a = new PoolAssembler(pool, baseCfg({
    keys: Array.from({ length: 17 }, (_, i) => 't' + i),
    count: 48,
    N: 17,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 20000,
  }));
  assert.strictEqual(a.minDistinctSourcesForGrid(), 3);
  var out = a.assembleResults(48);
  assert.strictEqual(out.length, 48);
  assert.strictEqual(a.resultsSatisfied(out), true);
});

test('sectionQuick N=15: one-source pool does not satisfy multi-archive grid after early relax window', () => {
  function mk(src, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, 't' + (i % 15), 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    'Wikimedia Commons': mk('Wikimedia Commons', 80, 'wc-'),
  });
  var sources = Array.from({ length: 24 }, (_, i) => ({ name: 'fetch' + i }));
  var a = new PoolAssembler(pool, baseCfg({
    keys: Array.from({ length: 15 }, (_, i) => 't' + i),
    count: 48,
    N: 15,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 16000,
  }));
  var out = a.assembleResults(48);
  assert.strictEqual(out.length, 48);
  assert.strictEqual(a.minDistinctSourcesForGrid(), 6);
  assert.strictEqual(a.resultsSatisfied(out), false);
});

test('sectionQuick N=17: minDistinct caps to 3 when only 3 bucket sources exist after 25s', () => {
  function mk(src, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, 't1', 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    'Victoria & Albert Museum': mk('Victoria & Albert Museum', 89, 'va'),
    'Wikimedia Commons': mk('Wikimedia Commons', 1, 'wc'),
    'Europeana (Central European Heritage)': mk('Europeana (Central European Heritage)', 1, 'eu'),
  });
  var sources = Array.from({ length: 24 }, (_, i) => ({ name: 'fetch' + i }));
  var a = new PoolAssembler(pool, baseCfg({
    count: 48,
    N: 17,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 26000,
  }));
  assert.strictEqual(a.minDistinctSourcesForGrid(), 3);
});

test('sectionQuick N=17: three-source pool can still assemble full count without source-cap shortfall', () => {
  function mk(src, theme, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, theme, 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    'Cleveland Museum of Art': []
      .concat(mk('Cleveland Museum of Art', 'ancient_roman', 22, 'cle-r-'))
      .concat(mk('Cleveland Museum of Art', 'ancient_egypt', 4, 'cle-e-')),
    'Victoria & Albert Museum': []
      .concat(mk('Victoria & Albert Museum', 'ancient_roman', 60, 'va-r-'))
      .concat(mk('Victoria & Albert Museum', 'ancient_greek', 2, 'va-g-'))
      .concat(mk('Victoria & Albert Museum', 'persian', 1, 'va-p-')),
    'Minneapolis Institute of Art': mk('Minneapolis Institute of Art', 'greco_bactrian', 1, 'mia-'),
  });
  var sources = Array.from({ length: 24 }, (_, i) => ({ name: 'fetch' + i }));
  var a = new PoolAssembler(pool, baseCfg({
    keys: [
      'ancient_egypt', 'ancient_greek', 'ancient_roman', 'etruscan', 'mesopotamian', 'persian',
      'minoan', 'celtic', 'norse', 'slavic', 'scythian', 'hunnic', 'nabataean', 'kushan',
      'greco_bactrian', 'urartian', 'eurasian_steppe'
    ],
    count: 48,
    N: 17,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 62000,
  }));
  assert.strictEqual(a.minDistinctSourcesForGrid(), 3);
  var out = a.assembleResults(48);
  assert.strictEqual(out.length, 48);
  assert.strictEqual(a.resultsSatisfied(out), true);
});

test('sectionQuick N=17: six-source near-minDistinct pool does not cap out at 29', () => {
  function mk(src, theme, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, theme, 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    'Metropolitan Museum': []
      .concat(mk('Metropolitan Museum', 'minoan', 10, 'met-m-'))
      .concat(mk('Metropolitan Museum', 'persian', 10, 'met-p-'))
      .concat(mk('Metropolitan Museum', 'ancient_roman', 6, 'met-r-')),
    'Wikimedia Commons': []
      .concat(mk('Wikimedia Commons', 'minoan', 10, 'wiki-m-'))
      .concat(mk('Wikimedia Commons', 'ancient_roman', 10, 'wiki-r-'))
      .concat(mk('Wikimedia Commons', 'etruscan', 2, 'wiki-e-')),
    'Victoria & Albert Museum': mk('Victoria & Albert Museum', 'persian', 6, 'va-p-'),
    'Cleveland Museum of Art': mk('Cleveland Museum of Art', 'ancient_roman', 2, 'cle-r-'),
    'Europeana': mk('Europeana', 'greco_bactrian', 4, 'eu-g-'),
    'Europeana (European Heritage)': mk('Europeana (European Heritage)', 'slavic', 1, 'euh-s-'),
  });
  var sources = Array.from({ length: 24 }, function(_, i) { return { name: 'fetch' + i }; });
  var a = new PoolAssembler(pool, baseCfg({
    keys: [
      'ancient_egypt', 'ancient_greek', 'ancient_roman', 'etruscan', 'mesopotamian', 'persian',
      'minoan', 'celtic', 'norse', 'slavic', 'scythian', 'hunnic', 'nabataean', 'kushan',
      'greco_bactrian', 'urartian', 'eurasian_steppe'
    ],
    count: 48,
    N: 17,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 70000,
  }));
  var out = a.assembleResults(48);
  assert.ok(out.length >= 33, 'six-source pool should not be trapped by a 29-result source-cap ceiling');
});

test('fewMultiWide N=5: thin-source pool can still reach requested count when source caps would otherwise strand it at ~32', () => {
  function mk(src, theme, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, theme, 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    'Wikimedia Commons': []
      .concat(mk('Wikimedia Commons', 'botanical', 86, 'wiki-b-'))
      .concat(mk('Wikimedia Commons', 'maps', 35, 'wiki-m-'))
      .concat(mk('Wikimedia Commons', 'anatomy', 9, 'wiki-a-')),
    'Minneapolis Institute of Art': mk('Minneapolis Institute of Art', 'botanical', 14, 'mia-b-'),
    'Victoria & Albert Museum': mk('Victoria & Albert Museum', 'maps', 11, 'va-m-'),
    'Europeana (European Heritage)': mk('Europeana (European Heritage)', 'maps', 1, 'eu-m-'),
    'Flickr Commons': mk('Flickr Commons', 'anatomy', 1, 'fli-a-'),
    'German Collections (BSB)': mk('German Collections (BSB)', 'anatomy', 1, 'bsb-a-'),
  });
  var sources = Array.from({ length: 24 }, function(_, i) { return { name: 'fetch' + i }; });
  var a = new PoolAssembler(pool, baseCfg({
    keys: ['paleontology_expanded', 'anatomy', 'zoological', 'maps', 'botanical'],
    count: 48,
    N: 5,
    fewThemes: true,
    sectionQuick: false,
    sourcesToQuery: sources,
    searchT0: Date.now() - 46000,
  }));
  var out = a.assembleResults(48);
  assert.strictEqual(a.minDistinctSourcesForGrid(), 4);
  assert.strictEqual(out.length, 48);
  assert.strictEqual(a.resultsSatisfied(out), true);
});

test('sectionQuick N=15: near-wall rich pool still returns requested count when source diversity is one short', () => {
  function mk(src, theme, n, p) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(row(src, theme, 'https://ex.com/' + p + i));
    return out;
  }
  var pool = makeFakePool({
    'Victoria & Albert Museum': []
      .concat(mk('Victoria & Albert Museum', 'opera_design', 90, 'va-o-'))
      .concat(mk('Victoria & Albert Museum', 'theatre_design', 90, 'va-t-'))
      .concat(mk('Victoria & Albert Museum', 'ballet_design', 83, 'va-b-')),
    'Cleveland Museum of Art': mk('Cleveland Museum of Art', 'funerary', 101, 'cle-f-'),
    'Wikimedia Commons': mk('Wikimedia Commons', 'processional_arts', 15, 'wc-p-'),
    'Minneapolis Institute of Art': mk('Minneapolis Institute of Art', 'wedding_celebration', 11, 'mia-w-'),
    'Flickr Commons': mk('Flickr Commons', 'performance_documentation', 7, 'fli-p-'),
    'Europeana': mk('Europeana', 'festival_design', 3, 'eu-f-'),
    'Europeana (Central European Heritage)': mk('Europeana (Central European Heritage)', 'textile', 2, 'euc-t-'),
    'Europeana (Nordic Heritage)': mk('Europeana (Nordic Heritage)', 'early_cinema', 1, 'eun-e-'),
    'German Collections (BSB)': mk('German Collections (BSB)', 'fireworks_display', 1, 'bsb-fi-'),
  });
  var sources = Array.from({ length: 24 }, function(_, i) { return { name: 'fetch' + i }; });
  var a = new PoolAssembler(pool, baseCfg({
    keys: [
      'funerary', 'ritual', 'ephemera', 'textile', 'performance_documentation', 'early_cinema',
      'theatre_design', 'opera_design', 'ballet_design', 'festival_design', 'fireworks_display',
      'funeral_decoration', 'wedding_celebration', 'coronation_ceremony', 'processional_arts'
    ],
    count: 48,
    N: 15,
    sectionQuick: true,
    fewThemes: true,
    sourcesToQuery: sources,
    searchT0: Date.now() - 61000,
  }));
  var out = a.assembleResults(48);
  assert.strictEqual(out.length, 48);
  assert.strictEqual(a.resultsSatisfied(out), true);
});

test('assembly dedupe does not collapse long URLs sharing first 100 chars', () => {
  function longUrl(suffix) {
    return 'https://images.example.com/common/prefix/that/is/very/long/and/shared/across/many/results/'
      + 'with/additional/path/segments/' + suffix + '.jpg';
  }
  var pool = makeFakePool({
    'Wikimedia Commons': [
      row('Wikimedia Commons', 't1', longUrl('alpha')),
      row('Wikimedia Commons', 't1', longUrl('beta')),
      row('Wikimedia Commons', 't1', longUrl('gamma')),
    ],
  });
  var a = new PoolAssembler(pool, baseCfg({
    singleArchive: true,
    sourcesToQuery: [{ name: 'fetchWikimedia' }],
    count: 3,
    N: 1,
  }));
  var out = a.assembleResults(3);
  assert.strictEqual(out.length, 3);
});

