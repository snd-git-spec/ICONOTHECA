#!/usr/bin/env node
/**
 * One-time / maintenance: splits src/config/terms-extended.js body into
 * src/config/terms/part-NN-*.js chunks (~MAX_LINES each, on section boundaries).
 *
 * Usage: node scripts/split-terms-extended.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'config', 'terms-extended.js');
const OUT_DIR = path.join(ROOT, 'src', 'config', 'terms');
const MAX_LINES = 900;
/** Max lines inside EXTENDED_TERMS body per file (excluding 3-line section banner). */
const MAX_CONTENT_LINES = MAX_LINES - 4;

const HEADER = `'use strict';
/**
 * Auto-split from terms-extended.js — edit via scripts/split-terms-extended.js workflow
 * or move lines between part files by hand. Merged by ../terms-extended.js
 */
`;

function extractBody(src) {
  const text = fs.readFileSync(src, 'utf8');
  const start = text.indexOf('var EXTENDED_TERMS = {');
  if (start < 0) throw new Error('Could not find var EXTENDED_TERMS');
  const brace = text.indexOf('{', start);
  const end = text.indexOf('\n};\n\nmodule.exports');
  if (end < 0) throw new Error('Could not find closing }; before module.exports');
  return text.slice(brace + 1, end).replace(/^\s*\n/, '');
}

function parseSections(body) {
  const lines = body.split(/\r?\n/);
  const sections = [];
  let i = 0;
  while (i < lines.length) {
    if (/^\/\/ ─{20,}$/.test(lines[i])) {
      const titleLine = lines[i + 1] || '';
      const bar2 = lines[i + 2] || '';
      if (!/^\/\/ ─{20,}$/.test(bar2)) {
        i += 1;
        continue;
      }
      const title = titleLine.replace(/^\/\/\s*/, '').trim() || 'UNTITLED';
      i += 3;
      const chunk = [];
      while (i < lines.length && !/^\/\/ ─{20,}$/.test(lines[i])) {
        chunk.push(lines[i]);
        i++;
      }
      sections.push({ title, lines: chunk });
    } else {
      i += 1;
    }
  }
  return sections;
}

/** Split section body into theme-sized blocks (key: [ ... ],). */
function themeBlocks(lines) {
  const blocks = [];
  let cur = [];
  for (const line of lines) {
    if (/^[a-z_][a-z0-9_]*: \[$/.test(line) && cur.length > 0) {
      blocks.push(cur);
      cur = [line];
    } else {
      cur.push(line);
    }
  }
  if (cur.length) blocks.push(cur);
  return blocks;
}

/** One banner section → one or more chunks under MAX_CONTENT_LINES. */
function expandOversizedSection(sec) {
  const L = sec.lines;
  if (L.length <= MAX_CONTENT_LINES) {
    return [{ title: sec.title, lines: L.slice() }];
  }
  const blocks = themeBlocks(L);
  const chunks = [];
  let cur = [];
  let curLen = 0;

  function flushCur() {
    if (!cur.length) return;
    chunks.push({ title: '', lines: cur.slice() });
    cur = [];
    curLen = 0;
  }

  for (const block of blocks) {
    if (block.length > MAX_CONTENT_LINES) {
      flushCur();
      let sp = 1;
      const total = Math.ceil(block.length / MAX_CONTENT_LINES);
      for (let i = 0; i < block.length; i += MAX_CONTENT_LINES) {
        chunks.push({
          title: `${sec.title} (split ${sp++}/${total})`,
          lines: block.slice(i, i + MAX_CONTENT_LINES),
        });
      }
      continue;
    }
    if (curLen + block.length > MAX_CONTENT_LINES && cur.length) flushCur();
    cur.push(...block);
    curLen += block.length;
  }
  flushCur();

  if (chunks.length === 1) {
    chunks[0].title = sec.title;
  } else {
    chunks.forEach((c, i) => {
      if (!c.title) c.title = i === 0 ? sec.title : `${sec.title} (continued ${i + 1})`;
    });
  }
  return chunks;
}

function slug(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'section';
}

function main() {
  if (!fs.existsSync(SRC)) {
    console.error('Missing', SRC);
    process.exit(1);
  }
  const body = extractBody(SRC);
  const sections = parseSections(body);
  if (sections.length === 0) {
    console.error('No sections parsed — check format.');
    process.exit(1);
  }

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const bundles = [];
  let current = { titles: [], lines: [], lineCount: 0 };

  function flush() {
    if (current.lines.length === 0) return;
    bundles.push({
      titles: current.titles.slice(),
      text: current.lines.join('\n'),
      lineCount: current.lineCount,
    });
    current = { titles: [], lines: [], lineCount: 0 };
  }

  for (const sec of sections) {
    const pieces = expandOversizedSection(sec);
    for (const piece of pieces) {
      const secLines = piece.lines.length + 4; // bars + title
      if (current.lineCount + secLines > MAX_LINES && current.lines.length > 0) {
        flush();
      }
      current.titles.push(piece.title);
      current.lines.push('// ─────────────────────────────────────────────────────────────────────────────');
      current.lines.push(`// ${piece.title}`);
      current.lines.push('// ─────────────────────────────────────────────────────────────────────────────');
      current.lines.push(...piece.lines);
      current.lineCount += secLines;
    }
  }
  flush();

  const oldParts = fs.readdirSync(OUT_DIR).filter((f) => /^part-\d{2}-/.test(f));
  for (const f of oldParts) fs.unlinkSync(path.join(OUT_DIR, f));

  bundles.forEach((b, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const slugPart = slug(b.titles[0] || 'chunk');
    const fname = `part-${num}-${slugPart}.js`;
    const outPath = path.join(OUT_DIR, fname);
    const inner = b.text.trimEnd() + '\n';
    const fileBody = `${HEADER}
module.exports = {
  EXTENDED_TERMS: {
${inner}  },
};
`;
    fs.writeFileSync(outPath, fileBody, 'utf8');
    console.log(fname, '~', b.lineCount, 'lines', '|', b.titles.slice(0, 2).join(' · '));
  });

  console.log('\nWrote', bundles.length, 'part files to', OUT_DIR);
  console.log('Next: replace terms-extended.js with aggregator (see repo terms-extended.js).');
}

main();
