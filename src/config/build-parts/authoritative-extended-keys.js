'use strict';
/**
 * Theme keys where per-theme extended terms (per-theme/*.js + per-theme-json/*.json)
 * should fully replace the prior themes.js term list for that key — do not union in
 * stale strings from EXISTING_THEMES. CSV rows and anchor phrases still merge after.
 *
 * Use after major cleanups of modular term files so old boilerplate does not return.
 */
const AUTHORITATIVE_EXTENDED_KEYS = new Set([
  'alchemy',
  'alchemy_world',
  // Divination & Astrology — hand-curated per-theme files replace stale AI-generated blobs
  'divination',
  'astrology',
  // Sacred geometry — hand-curated JSON entries file is authoritative
  'sacred_geometry',
  // Pacific themes — per-theme/*.js fully replaces stale themes.js terms
  'polynesian',
  'melanesian',
  'aboriginal',
  'micronesian',
  // Veduta & Cosmological — rewrites stripped the X/veduta anti-pattern junk
  'veduta',
  'cosmological_diagrams',
  // Heraldry — major rewrite replaced boilerplate with real content
  'heraldry',
  // Maps — maps.json had 70/80 AI junk terms causing broad false positives
  'maps',
]);

module.exports = { AUTHORITATIVE_EXTENDED_KEYS };
