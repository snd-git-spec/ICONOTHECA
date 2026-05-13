'use strict';
/**
 * Load extended terms: terms-extended.js (optional base) + terms/per-theme/*.js
 * + optional per-theme-json/*.json (union-merged with prior terms, deduped).
 * Used by build-themes.js and scripts/split-extended-terms-per-theme.js.
 */
const fs = require('fs');
const path = require('path');

/**
 * @param {string} repoRoot - absolute path to project root (directory containing src/)
 * @param {{ skipCacheClear?: boolean }} [opts]
 * @returns {{ EXTENDED_TERMS: Record<string, string[]>, jsonOverrides: number, perThemeModules: number, warnings: string[] }}
 */
function loadExtendedTerms(repoRoot, opts) {
  opts = opts || {};
  const configDir = path.join(repoRoot, 'src', 'config');
  const termsPath = path.join(configDir, 'terms-extended.js');
  const warnings = [];

  if (!opts.skipCacheClear) {
    try {
      delete require.cache[require.resolve(termsPath)];
    } catch (_) {}
    const termsDir = path.join(configDir, 'terms');
    if (fs.existsSync(termsDir)) {
      for (const f of fs.readdirSync(termsDir)) {
        if (!f.endsWith('.js')) continue;
        try {
          delete require.cache[require.resolve(path.join(termsDir, f))];
        } catch (_) {}
      }
      const perThemeDir = path.join(termsDir, 'per-theme');
      if (fs.existsSync(perThemeDir)) {
        for (const f of fs.readdirSync(perThemeDir)) {
          if (!f.endsWith('.js')) continue;
          try {
            delete require.cache[require.resolve(path.join(perThemeDir, f))];
          } catch (_) {}
        }
      }
    }
  }

  let raw = {};
  try {
    raw = require(termsPath).EXTENDED_TERMS || {};
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') warnings.push('terms-extended.js: ' + e.message);
    // Otherwise terms-extended.js simply doesn't exist — that's fine, per-theme files are the source
  }
  const EXTENDED_TERMS = {};
  for (const k of Object.keys(raw)) {
    const arr = raw[k];
    if (Array.isArray(arr)) EXTENDED_TERMS[k] = arr.slice();
  }

  const perThemeDir = path.join(configDir, 'terms', 'per-theme');
  let perThemeModules = 0;
  if (fs.existsSync(perThemeDir)) {
    for (const f of fs.readdirSync(perThemeDir).sort()) {
      if (!f.endsWith('.js')) continue;
      const key = path.basename(f, '.js');
      const modPath = path.join(perThemeDir, f);
      try {
        const mod = require(modPath);
        const arr = Array.isArray(mod) ? mod : mod && mod.terms;
        if (Array.isArray(arr)) {
          EXTENDED_TERMS[key] = arr.map(String);
          perThemeModules += 1;
        } else {
          warnings.push(`per-theme: skip ${f} (export an array or { terms: [] })`);
        }
      } catch (e) {
        warnings.push(`per-theme: skip ${f} (${e.message})`);
      }
    }
  }

  const jsonDir = path.join(configDir, 'terms', 'per-theme-json');
  let jsonOverrides = 0;
  if (fs.existsSync(jsonDir)) {
    for (const jf of fs.readdirSync(jsonDir)) {
      if (!jf.endsWith('.json')) continue;
      const jkey = path.basename(jf, '.json');
      const jp = path.join(jsonDir, jf);
      try {
        const parsed = JSON.parse(fs.readFileSync(jp, 'utf8'));
        if (Array.isArray(parsed)) {
          const incoming = parsed.map(String);
          const prior = EXTENDED_TERMS[jkey] || [];
          const seen = new Set(prior.map((t) => String(t).trim().toLowerCase()).filter(Boolean));
          const merged = prior.slice();
          for (const t of incoming) {
            const k = String(t).trim().toLowerCase();
            if (!k || seen.has(k)) continue;
            seen.add(k);
            merged.push(String(t).trim());
          }
          EXTENDED_TERMS[jkey] = merged;
          jsonOverrides += 1;
        } else {
          warnings.push(`per-theme-json: skip ${jf} (not a JSON array)`);
        }
      } catch (e) {
        warnings.push(`per-theme-json: skip ${jf} (${e.message})`);
      }
    }
  }

  return { EXTENDED_TERMS, jsonOverrides, perThemeModules, warnings };
}

module.exports = { loadExtendedTerms };
