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
    assert.strictEqual(mergeRoot('temple_of_set'), 'church_of_satan');
    assert.strictEqual(mergeRoot('xiongnu'), 'eurasian_steppe');
    assert.strictEqual(mergeRoot('ottoman_art'), 'islamic');
    assert.strictEqual(mergeRoot('silla'), 'three_kingdoms_korea');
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

  it('grimoires parent pool avoids broad generic occult terms', () => {
    assert.ok(!THEMES.grimoires.terms.includes('magical talisman'));
    assert.ok(!THEMES.grimoires.terms.includes('sigil magic'));
    assert.ok(!THEMES.grimoires.terms.includes('necromantic text'));
  });

  it('photography term pools avoid generic object-suffix junk', () => {
    assert.ok(!expandedTermsForTheme('documentary_photography').some((t) => /ritual implement|border decoration|cult statue|temple relief/i.test(t)));
    assert.ok(!expandedTermsForTheme('daguerreotype').some((t) => /scientific diagram|natural history plate|cult statue/i.test(t)));
  });

  it('expandedAnchorsForTheme includes child anchors', () => {
    const anch = expandedAnchorsForTheme('eurasian_steppe');
    assert.ok(Array.isArray(anch));
    assert.ok(anch.length > 0);
  });

  it('latin_american_folk_magic no longer inherits filipino child vocabulary', () => {
    assert.notStrictEqual(mergeRoot('filipino_folk_catholicism'), 'latin_american_folk_magic');
    const exp = expandedTermsForTheme('latin_american_folk_magic');
    assert.ok(!exp.some((t) => /philipp|babaylan|anito|orasyon/i.test(t)));
  });

  it('documentary and daguerreotype no longer inherit poisoned photography children', () => {
    assert.notStrictEqual(mergeRoot('photomontage'), 'documentary_photography');
    assert.notStrictEqual(mergeRoot('ethnographic_photography'), 'documentary_photography');
    assert.notStrictEqual(mergeRoot('pictorialist_photography'), 'daguerreotype');
  });
});
