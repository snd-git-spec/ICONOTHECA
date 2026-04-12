'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  mergeRoot,
  mergedDescendantKeys,
  expandedTermsForTheme,
  expandedAnchorsForTheme,
} = require('../src/config/theme-term-pool');
const { THEMES } = require('../src/config/themes');

describe('theme-term-pool (cross-child sampling)', () => {
  it('mergeRoot resolves hidden child to visible parent', () => {
    assert.strictEqual(mergeRoot('demonology_red_dragon'), 'grimoires');
    assert.strictEqual(mergeRoot('khazar'), 'eurasian_steppe');
    assert.strictEqual(mergeRoot('grimoires'), 'grimoires');
    assert.strictEqual(mergeRoot('temple_of_set'), 'ceremonial');
    assert.strictEqual(mergeRoot('xiongnu'), 'eurasian_steppe');
    assert.strictEqual(mergeRoot('ottoman_art'), 'islamic');
    assert.strictEqual(mergeRoot('silla'), 'korean');
  });

  it('mergedDescendantKeys lists all keys that fold into parent', () => {
    const d = mergedDescendantKeys('grimoires');
    assert.ok(d.includes('demonology_red_dragon'));
    assert.ok(d.includes('demonology_black_pullet'));
    assert.ok(!d.includes('grimoires'));
  });

  it('expandedTermsForTheme unions parent and merged children (deduped)', () => {
    const parentLen = (THEMES.grimoires && THEMES.grimoires.terms) ? THEMES.grimoires.terms.length : 0;
    const exp = expandedTermsForTheme('grimoires');
    assert.ok(exp.length >= parentLen);
    // Term curated on child theme, not necessarily on parent-only list
    assert.ok(
      exp.some((t) => /red dragon/i.test(t) && /grimoire|pact|devil/i.test(t)),
      'expected child grimoire vocabulary in parent pool'
    );
  });

  it('grimoires parent pool lists curated grimoire-specific phrases', () => {
    assert.ok(
      THEMES.grimoires.terms.some((t) => /grimorium|solomon|picatrix|pullet/i.test(t)),
      'expected named-grimoire vocabulary on parent'
    );
  });

  it('expandedAnchorsForTheme includes child anchors', () => {
    const anch = expandedAnchorsForTheme('eurasian_steppe');
    assert.ok(Array.isArray(anch));
    assert.ok(anch.length > 0);
  });

  it('filipino folk catholicism merges to southeast_asian, not latin_american_folk_magic', () => {
    assert.strictEqual(mergeRoot('filipino_folk_catholicism'), 'southeast_asian');
    assert.notStrictEqual(mergeRoot('filipino_folk_catholicism'), 'latin_american_folk_magic');
  });

  it('photography UI merges: ethnographic and daguerreotype fold into documentary / pictorialist parents', () => {
    assert.strictEqual(mergeRoot('photomontage'), 'pictorialist_photography');
    assert.strictEqual(mergeRoot('ethnographic_photography'), 'documentary_photography');
    assert.strictEqual(mergeRoot('daguerreotype'), 'pictorialist_photography');
    assert.notStrictEqual(mergeRoot('pictorialist_photography'), 'daguerreotype');
  });
});
