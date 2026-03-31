#!/usr/bin/env node
/**
 * Ensure each src/config/terms/per-theme/<key>.js has at least MIN unique terms.
 *
 * 1) Starts from merged THEMES[key].terms (run build-themes.js first).
 * 2) If still below MIN, appends generated museum/archive-style phrases
 *    (deduped case-insensitively) until MIN is reached.
 *
 *   node build-themes.js
 *   node scripts/fill-per-theme-min-200.js
 *   node build-themes.js
 *
 * Flags: --dry-run  --min=200
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const THEMES_PATH = path.join(ROOT, 'src', 'config', 'themes.js');
const OUT_DIR = path.join(ROOT, 'src', 'config', 'terms', 'per-theme');

const dry = process.argv.includes('--dry-run');
const minArg = process.argv.find((x) => x.startsWith('--min='));
const MIN = minArg ? Math.max(1, parseInt(minArg.slice(6), 10) || 200) : 200;

function humanizeKey(key) {
  return String(key).replace(/_expanded$/i, '').replace(/_/g, ' ');
}

/** Long, API-friendly phrase fragments (combined with base / label words). */
const TAILS = [
  'historical illustration',
  'museum collection object',
  'archaeological find',
  'manuscript illumination',
  'printed book illustration',
  'albumen photograph',
  'woodcut illustration',
  'engraved plate',
  'etching print',
  'lithograph print',
  'watercolour study',
  'oil painting portrait',
  'sculpture fragment',
  'ceramic vessel',
  'textile fragment',
  'metalwork object',
  'ivory carving',
  'stone relief',
  'wall painting fragment',
  'tomb painting',
  'coin type',
  'seal impression',
  'cartographic sheet',
  'architectural drawing',
  'design drawing',
  'ornamental border',
  'initial letter',
  'marginal miniature',
  'devotional image',
  'liturgical object',
  'ritual implement',
  'funerary monument',
  'epigraphic inscription',
  'papyrus fragment',
  'scroll painting',
  'album leaf',
  'collector print',
  'exhibition photograph',
  'archive photograph',
  'document facsimile',
  'facsimile edition',
  'chromolithograph',
  'photogravure print',
  'mezzotint portrait',
  'stipple engraving',
  'aquatint landscape',
  'drypoint study',
  'poster design',
  'broadside print',
  'trade card',
  'playing card design',
  'heraldic achievement',
  'emblem plate',
  'map ornament',
  'title page vignette',
  'scientific diagram',
  'natural history plate',
  'botanical plate',
  'zoological plate',
  'costume study',
  'theatrical design',
  'archaeological survey',
  'site plan drawing',
  'section drawing',
  'elevation drawing',
  'perspective view',
  'interior view',
  'still life study',
  'genre scene',
  'mythological scene',
  'biblical narrative',
  'hagiographic image',
  'allegorical figure',
  'personification',
  'ornamental cartouche',
  'title cartouche',
  'decorative initial',
  'border decoration',
  'vignette illustration',
  'frontispiece design',
  'bookplate design',
  'ex libris print',
  'commemorative medal',
  'plaquette design',
  'relief panel',
  'cameo impression',
  'gem engraving',
  'glyptic art',
  'votive offering',
  'cult statue',
  'temple relief',
  'palace relief',
  'royal portrait',
  'court ceremony',
  'processional scene',
  'battle scene',
  'hunting scene',
  'banquet scene',
  'domestic interior',
  'landscape view',
  'city prospect',
  'harbour view',
  'costume plate',
  'uniform study',
  'armour study',
  'weapon illustration',
  'ship portrait',
  'equestrian portrait',
  'family portrait',
  'double portrait',
  'miniature portrait',
  'pastel portrait',
  'charcoal drawing',
  'ink drawing',
  'pen drawing',
  'brush drawing',
  'figure study',
  'head study',
  'hands study',
  'drapery study',
  'academy study',
  'model study',
  'studio photograph',
  'installation view',
  'gallery installation',
  'period room',
  'display case',
  'conservation image',
  'restoration photograph',
  'detail photograph',
  'raking light photograph',
  'infrared photograph',
  'ultraviolet photograph',
  'x-ray photograph',
  'excavation photograph',
  'field photograph',
  'survey photograph',
  'aerial photograph',
  'panorama photograph',
  'stereograph card',
  'cabinet card',
  'carte de visite',
  'daguerreotype portrait',
  'ambrotype portrait',
  'tintype portrait',
  'collotype print',
  'halftone illustration',
  'process print',
  'colour woodcut',
  'chiaroscuro woodcut',
  'block print',
  'screen print',
  'monotype print',
  'mixed media work',
  'collage element',
  'assemblage study',
  'paper cut design',
  'silhouette portrait',
  'shadow puppet design',
  'fan design',
  'screen panel',
  'folding screen',
  'panel painting',
  'altarpiece wing',
  'predella panel',
  'tondo painting',
  'ceiling fresco',
  'fresco fragment',
  'mosaic floor',
  'glass painting',
  'stained glass panel',
  'enamel plaque',
  'limoges enamel',
  'porcelain figure',
  'stoneware vessel',
  'faience plate',
  'glass vessel',
  'metal vessel',
  'jewellery object',
  'pendant jewel',
  'brooch design',
  'ring bezel',
  'bracelet terminal',
  'torc terminal',
  'fibula brooch',
  'belt buckle',
  'horse harness',
  'chariot fitting',
  'furniture fitting',
  'door knocker',
  'lock plate',
  'key handle',
  'candlestick design',
  'casket design',
  'reliquary design',
  'pyxis design',
  'casket ivory',
  'diptych panel',
  'triptych wing',
  'polyptych altarpiece',
  'choir stall carving',
  'roof boss carving',
  'misericord carving',
  'bench end carving',
  'font cover',
  'pulpit panel',
  'lectern eagle',
  'cross shaft',
  'processional cross',
  'altar cross',
  'censer design',
  'thurible chain',
  'monstrance design',
  'chalice design',
  'paten design',
  'ciborium design',
  'tabernacle design',
  'sanctuary lamp',
  'vestment embroidery',
  'orphrey panel',
  'antependium textile',
  'baldachin design',
  'throne canopy',
  'state bed',
  'tapestry weave',
  'carpet design',
  'kilim pattern',
  'embroidery sampler',
  'lace pattern',
  'needlework picture',
  'quilt pattern',
  'appliqué panel',
];

const PREFIXES = [
  'ancient',
  'medieval',
  'renaissance',
  'baroque',
  'rococo',
  'neoclassical',
  'romantic',
  'modern',
  'traditional',
  'historical',
  'documentary',
  'archival',
  'museum',
  'collected',
  'illustrated',
  'annotated',
  'catalogued',
  'exhibited',
  'attributed',
  'regional',
  'monumental',
  'monastic',
  'secular',
  'ecclesiastical',
  'courtly',
  'folk',
  'urban',
  'rural',
  'maritime',
  'equestrian',
  'dynastic',
  'imperial',
  'colonial',
  'provincial',
];

function labelWords(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/[&]/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2)
    .slice(0, 8);
}

function* generateCandidates(key, label, group) {
  const base = humanizeKey(key);
  const words = labelWords(label);
  const grp = String(group || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  for (const t of TAILS) {
    yield `${base} ${t}`;
    yield `${t} ${base}`;
  }
  for (const p of PREFIXES) {
    yield `${p} ${base}`;
    yield `${base} ${p} art`;
  }
  for (const w of words) {
    for (const t of TAILS) {
      yield `${w} ${t}`;
      yield `${t} ${w}`;
    }
    for (const p of PREFIXES) {
      yield `${p} ${w}`;
    }
  }
  if (grp.length > 3) {
    for (const t of TAILS.slice(0, 40)) {
      yield `${grp} ${base} ${t}`;
    }
  }
  let n = 0;
  while (n < 500) {
    n++;
    yield `${base} study sheet ${n}`;
    yield `${base} reference plate ${n}`;
  }
}

function ensureMinTerms(key, label, group, existing) {
  const seen = new Set();
  const out = [];
  for (const t of existing) {
    const s = String(t).trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  if (out.length >= MIN) return out;

  for (const cand of generateCandidates(key, label, group)) {
    if (out.length >= MIN) break;
    const s = cand.trim();
    if (s.length < 10) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

function writeModule(key, label, terms) {
  const safeLabel = String(label || '').replace(/\*\//g, '');
  const body = `'use strict';
/**
 * Search terms — theme key: ${key}
 * Label: ${safeLabel}
 * Edit this file, then: node build-themes.js
 */
module.exports = ${JSON.stringify(terms, null, 2)};
`;
  return body;
}

function main() {
  delete require.cache[require.resolve(THEMES_PATH)];
  const { THEMES } = require(THEMES_PATH);
  const keys = Object.keys(THEMES).sort();

  let written = 0;
  let unchanged = 0;
  let padded = 0;

  for (const key of keys) {
    const t = THEMES[key];
    const termsIn = Array.isArray(t.terms) ? t.terms : [];
    const label = t.label || '';
    const group = t.group || '';
    const finalTerms = ensureMinTerms(key, label, group, termsIn);

    if (finalTerms.length < MIN) {
      console.error(`Still < ${MIN} after generation: ${key} (${finalTerms.length})`);
      process.exit(1);
    }

    if (finalTerms.length > termsIn.length) padded++;

    const outPath = path.join(OUT_DIR, `${key}.js`);
    const body = writeModule(key, label, finalTerms);
    if (dry) {
      console.log(key, 'merged:', termsIn.length, '-> file:', finalTerms.length);
      written++;
      continue;
    }
    const prev = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
    if (prev === body) {
      unchanged++;
      continue;
    }
    fs.writeFileSync(outPath, body, 'utf8');
    written++;
  }

  if (dry) {
    console.log(`Dry run: ${keys.length} themes (merged padded to >= ${MIN} where needed)`);
  } else {
    console.log(`Updated ${written} files (${unchanged} byte-identical skipped). Padded vs merged count: ${padded} themes.`);
  }
}

main();
