'use strict';

/**
 * Lightweight aggregators for doSearch debug JSON (keeps index.js readable).
 */

/**
 * @param {Array<{host?: string, status?: number, ms?: number}>|null|undefined} entries
 * @returns {{ byStatus: Record<string, number>, byHost: Record<string, Record<string, number>>, total: number }|null}
 */
function summarizeApiHttpTrace(entries) {
  if (!entries || !entries.length) return null;
  var byStatus = Object.create(null);
  var byHost = Object.create(null);
  for (var i = 0; i < entries.length; i++) {
    var ev = entries[i];
    if (!ev) continue;
    var st = ev.status;
    if (st == null) continue;
    var sk = String(st);
    byStatus[sk] = (byStatus[sk] || 0) + 1;
    var h = ev.host || '_';
    if (!byHost[h]) byHost[h] = Object.create(null);
    byHost[h][sk] = (byHost[h][sk] || 0) + 1;
  }
  var total = Object.keys(byStatus).reduce(function(s, k) {
    return s + byStatus[k];
  }, 0);
  if (!total) return null;
  return { byStatus: byStatus, byHost: byHost, total: total };
}

/**
 * Refine assembledShort* reasons using aggregate search stats (for JSON export only).
 * @param {string} base
 * @param {{ timedQueryCalls: number, timedQueryEmpty: number, timedQueryTimeouts: number, timedQueryErrors: number }} stats
 * @param {{ apiRowsTotal?: number, poolAddsFromTasks?: number }} ingest
 */
function refineIncompleteReason(base, stats, ingest, timeCapHit) {
  if (base !== 'assembledShort_fuse' && base !== 'assembledShort') return base;
  var calls = stats.timedQueryCalls || 0;
  var empty = stats.timedQueryEmpty || 0;
  var timeouts = stats.timedQueryTimeouts || 0;
  var errors = stats.timedQueryErrors || 0;
  if (calls > 0 && empty / calls >= 0.82) {
    return base === 'assembledShort_fuse' ? 'assembledShort_fuse_highEmptyRate' : 'assembledShort_highEmptyRate';
  }
  if (timeouts >= 12 && timeouts > errors * 2) {
    return base === 'assembledShort_fuse' ? 'assembledShort_fuse_timeoutHeavy' : 'assembledShort_timeoutHeavy';
  }
  if (ingest && ingest.apiRowsTotal > 0 && ingest.poolAddsFromTasks != null) {
    var lost = ingest.apiRowsTotal - ingest.poolAddsFromTasks;
    if (lost / ingest.apiRowsTotal >= 0.75 && ingest.apiRowsTotal >= 40) {
      return base === 'assembledShort_fuse' ? 'assembledShort_fuse_highFilterLoss' : 'assembledShort_highFilterLoss';
    }
  }
  if (timeCapHit && base === 'assembledShort_fuse') return 'assembledShort_fuse';
  return base;
}

/**
 * Top-N key counts from a frequency map (stable enough for debug JSON).
 * @param {Record<string, number>} m
 * @param {number} n
 */
function topNHistogram(m, n) {
  if (!m || !n) return null;
  var pairs = Object.keys(m).map(function(k) {
    return [k, m[k]];
  });
  pairs.sort(function(a, b) {
    return b[1] - a[1];
  });
  var out = Object.create(null);
  for (var i = 0; i < pairs.length && i < n; i++) {
    out[pairs[i][0]] = pairs[i][1];
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Medium + coarse date-era coverage from raw bucket rows (diversity debugging).
 * @param {Record<string, object[]>} buckets
 */
function poolCollectionSignals(buckets) {
  if (!buckets) return null;
  var med = Object.create(null);
  var eras = Object.create(null);
  Object.keys(buckets).forEach(function(src) {
    (buckets[src] || []).forEach(function(w) {
      if (!w) return;
      var rawM = w.medium != null ? String(w.medium).trim() : '';
      var mk = rawM ? rawM.slice(0, 56) : '(no medium)';
      med[mk] = (med[mk] || 0) + 1;
      var ds = String(w.date || '').trim();
      var era = '(undated)';
      var ym = ds.match(/(\d{3,4})/);
      if (ym) {
        var y = parseInt(ym[1], 10);
        if (y >= 100 && y <= 2100) era = String(Math.floor(y / 100) * 100) + 's';
      }
      eras[era] = (eras[era] || 0) + 1;
    });
  });
  return {
    mediumTop: topNHistogram(med, 14),
    dateEraTop: topNHistogram(eras, 10),
  };
}

module.exports = {
  summarizeApiHttpTrace,
  refineIncompleteReason,
  poolCollectionSignals,
};
