#!/usr/bin/env node
'use strict';
/**
 * Quick HTTP probes against museum APIs (status, latency, timeout).
 * Does not run the full search pipeline.
 */
const PROBES = [
  {
    label: 'met_search',
    url: 'https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&isPublicDomain=true&q=medieval',
  },
  {
    label: 'artic_search',
    url: 'https://api.artic.edu/api/v1/artworks/search?q=landscape&limit=2&fields=id,title',
  },
  {
    label: 'cleveland_search',
    url: 'https://openaccess-api.clevelandart.org/api/artworks/?q=bronze&has_image=1&cc0=1&limit=2',
  },
];

async function probeOne(p) {
  const t0 = Date.now();
  try {
    const r = await fetch(p.url, { signal: AbortSignal.timeout(25000) });
    const ms = Date.now() - t0;
    return { label: p.label, url: p.url, ok: r.ok, status: r.status, ms };
  } catch (e) {
    const ms = Date.now() - t0;
    return { label: p.label, url: p.url, ok: false, error: e && e.name ? e.name : String(e), ms };
  }
}

async function main() {
  const rows = [];
  for (const p of PROBES) {
    rows.push(await probeOne(p));
  }
  console.log(JSON.stringify(rows, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
