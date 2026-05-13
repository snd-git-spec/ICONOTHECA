'use strict';
/**
 * Parses THE ICONOTHECA theme CSV data rows (no header).
 * Format: Section,Key,Label,Count,"term1, term2, ..."
 * Label may contain commas when wrapped in double quotes ("" for escape).
 * @param {string[]} lines — data rows only
 * @param {number} [firstLineNumber=2] — 1-based file line number of lines[0]
 */
function parseIconothecaThemeCsvLines(lines, firstLineNumber = 2) {
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const endRe = /,(\d+),"(.*)"\s*$/;
    const em = line.match(endRe);
    if (!em) {
      console.warn('skip line', firstLineNumber + i, line.slice(0, 100));
      continue;
    }
    const cleanTerms = em[2]
      .split(/\s*,\s*/)
      .map((t) => t.replace(/\s+expanded\b/gi, '').replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean);

    const before = line.slice(0, line.length - em[0].length);
    const fc = before.indexOf(',');
    if (fc < 0) {
      console.warn('skip line', firstLineNumber + i, line.slice(0, 100));
      continue;
    }
    const section = before.slice(0, fc).trim().replace(/^❧\s*/, '');
    const rest = before.slice(fc + 1);
    const sc = rest.indexOf(',');
    if (sc < 0) {
      console.warn('skip line', firstLineNumber + i, line.slice(0, 100));
      continue;
    }
    const key = rest.slice(0, sc).trim();
    let rawLabel = rest.slice(sc + 1).trim();
    if (rawLabel.startsWith('"') && rawLabel.endsWith('"')) {
      rawLabel = rawLabel.slice(1, -1).replace(/""/g, '"');
    }
    const label = rawLabel.replace(/\s+Expanded$/i, '').trim();

    if (!key || !label) {
      console.warn('skip line', firstLineNumber + i, line.slice(0, 100));
      continue;
    }
    rows.push({ section, key, label, terms: cleanTerms });
  }
  return rows;
}

module.exports = { parseIconothecaThemeCsvLines };
