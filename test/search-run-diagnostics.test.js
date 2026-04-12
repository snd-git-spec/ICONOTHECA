'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  summarizeApiHttpTrace,
  refineIncompleteReason,
  poolCollectionSignals,
} = require('../src/search/diagnostics/search-run-diagnostics');

describe('search-run-diagnostics', () => {
  it('summarizeApiHttpTrace groups status and host', () => {
    var s = summarizeApiHttpTrace([
      { host: 'a.example', status: 429 },
      { host: 'a.example', status: 429 },
      { host: 'b.example', status: 400 },
    ]);
    assert.strictEqual(s.total, 3);
    assert.strictEqual(s.byStatus['429'], 2);
    assert.strictEqual(s.byStatus['400'], 1);
    assert.strictEqual(s.byHost['a.example']['429'], 2);
  });

  it('refineIncompleteReason flags high empty rate', () => {
    var r = refineIncompleteReason(
      'assembledShort_fuse',
      { timedQueryCalls: 100, timedQueryEmpty: 90, timedQueryTimeouts: 0, timedQueryErrors: 0 },
      { apiRowsTotal: 0, poolAddsFromTasks: 0 },
      true
    );
    assert.strictEqual(r, 'assembledShort_fuse_highEmptyRate');
  });

  it('poolCollectionSignals returns medium and era histograms', () => {
    var b = {
      Met: [
        { medium: 'Oil', date: '1800' },
        { medium: 'Oil', date: '1920' },
      ],
    };
    var sig = poolCollectionSignals(b);
    assert.ok(Object.keys(sig.mediumTop).some(function(k) { return /oil/i.test(k); }));
    assert.ok(sig.dateEraTop['1800s'] >= 1 || sig.dateEraTop['1900s'] >= 1);
  });
});
