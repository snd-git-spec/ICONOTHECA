/**
 * Search diagnostics UI (debug panel, JSON export). Kept out of build-themes.js so it
 * can be edited and reviewed as a normal script. Loaded before the main inline bundle.
 */
(function () {
  'use strict';

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var SEARCH_DEBUG_LS = 'iconothicaSearchDebug';
  var lastSearchDebugPayload = null;

  function isSearchDebugOn() {
    var t = document.getElementById('searchDebugToggle');
    return t && t.checked;
  }

  function onSearchDebugToggle() {
    var t = document.getElementById('searchDebugToggle');
    if (t) localStorage.setItem(SEARCH_DEBUG_LS, t.checked ? '1' : '0');
  }

  function initSearchDebugToggle() {
    var t = document.getElementById('searchDebugToggle');
    if (!t) return;
    t.checked = localStorage.getItem(SEARCH_DEBUG_LS) === '1';
  }

  function stripSearchPayloadForJson(d) {
    if (!d || typeof d !== 'object') return d;
    var o = {};
    for (var k in d) {
      if (k === 'results' && Array.isArray(d.results)) {
        o.results = {
          n: d.results.length,
          sampleTitles: d.results.slice(0, 8).map(function (w) {
            return w && w.title ? String(w.title).slice(0, 120) : '';
          }),
        };
      } else {
        o[k] = d[k];
      }
    }
    return o;
  }

  function renderSearchDiagnostics(d) {
    var wrap = document.getElementById('searchDebugSummary');
    if (!wrap) return;
    if (!d || !isSearchDebugOn()) {
      wrap.innerHTML = '';
      lastSearchDebugPayload = null;
      return;
    }
    lastSearchDebugPayload = stripSearchPayloadForJson(d);
    function cell(v) {
      if (v === null || v === undefined) return '\u2014';
      if (typeof v === 'boolean') return v ? 'true' : 'false';
      return String(v);
    }
    function row(a, b) {
      return '<tr><th>' + esc(a) + '</th><td>' + esc(cell(b)) + '</td></tr>';
    }
    var ps = d.poolStats || {};
    var html = '<table>';
    html += row('complete', d.complete);
    html += row(
      'assembled / requested',
      cell(d.assembledCount != null ? d.assembledCount : (d.results || []).length) +
        ' / ' +
        cell(d.requestedCount)
    );
    html += row('totalBuckets', d.totalBuckets);
    html += row('duplicateRejectApprox', d.duplicateRejectApprox);
    html += row(
      'pool duplicate URL / global / IA / Euro title / recent session',
      [ps.duplicateRejectUrl, ps.duplicateRejectGlobal, ps.duplicateRejectIaDedup, ps.duplicateRejectEuroTitle || 0, ps.duplicateRejectRecentSession || 0].map(cell).join(' / ')
    );
    html += row(
      'timedQuery calls / nonEmpty / empty / timeouts / errors',
      [d.timedQueryCalls, d.timedQueryNonEmpty, d.timedQueryEmpty, d.timedQueryTimeouts, d.timedQueryErrors]
        .map(cell)
        .join(' / ')
    );
    html += row('timeCapHit', d.timeCapHit);
    html += row(
      'distinctSources buckets / assembly / min required',
      [d.distinctSourcesInBuckets, d.distinctSourcesInAssembly, d.minDistinctSourcesRequired].map(cell).join(' / ')
    );
    var fna = d.fetchersNeverAttempted;
    html += row('fetchersNeverAttempted', Array.isArray(fna) ? (fna.length ? fna.join(', ') : '\u2014') : fna);
    html += row('incompleteReason', d.incompleteReason);
    if (d.taskIngestTotals && typeof d.taskIngestTotals === 'object') {
      html += row(
        'ingest apiRows / poolAdds / pipelineLoss (approx)',
        [d.taskIngestTotals.apiRows, d.taskIngestTotals.poolAdds, d.taskIngestTotals.pipelineLossApprox].map(cell).join(' / ')
      );
    }
    if (d.tasksSkippedDryStreak != null) {
      html += row('tasksSkippedDryStreak', d.tasksSkippedDryStreak);
    }
    if (ps.rejectRows && typeof ps.rejectRows === 'object') {
      html += row('pool rejectRows (relevance / common / dup / …)', esc(JSON.stringify(ps.rejectRows)));
    }
    if (d.phasePoolGrowth && typeof d.phasePoolGrowth === 'object') {
      html += row('phasePoolGrowth (rows added per stage)', esc(JSON.stringify(d.phasePoolGrowth)));
    }
    if (d.apiHttpStatusSummary && d.apiHttpStatusSummary.byStatus) {
      html += row('HTTP status counts (all APIs)', esc(JSON.stringify(d.apiHttpStatusSummary.byStatus)));
    }
    html += row('usedFrozenGrid', d.usedFrozenGrid);
    if (d.uniqueUrlsInPool != null && d.totalBuckets != null) {
      html += row('uniqueUrlsInPool / totalBuckets', cell(d.uniqueUrlsInPool) + ' / ' + cell(d.totalBuckets));
    }
    html += row('seenKeysCount', d.seenKeysCount);
    html += row('straggler waves (run / cap)', cell(d.mandatoryStragglerWavesRun) + ' / ' + cell(d.mandatoryStragglerWavesCap));
    if (Array.isArray(d.themesWithZeroHits) && d.themesWithZeroHits.length) {
      var zprev = d.themesWithZeroHits.slice(0, 36).join(', ');
      if (d.themesWithZeroHits.length > 36) zprev += ' \u2026';
      html += row('themesWithZeroHits (' + d.themesWithZeroHits.length + ')', zprev);
    }
    html += '</table>';
    if (d.searchProfile) {
      html +=
        '<p class="search-debug-subh">searchProfile</p><pre class="search-debug-tracepre">' +
        esc(JSON.stringify(d.searchProfile, null, 2)) +
        '</pre>';
    }
    if (d.bucketSizesBySource && typeof d.bucketSizesBySource === 'object') {
      var bs = Object.keys(d.bucketSizesBySource).map(function (s) {
        return [s, d.bucketSizesBySource[s]];
      });
      bs.sort(function (a, b) {
        return b[1] - a[1];
      });
      var bobj = {};
      for (var bi = 0; bi < bs.length; bi++) bobj[bs[bi][0]] = bs[bi][1];
      html +=
        '<p class="search-debug-subh">bucketSizesBySource (sorted desc)</p><pre class="search-debug-tracepre">' +
        esc(JSON.stringify(bobj, null, 2)) +
        '</pre>';
    }
    if (d.themeRowsInPool && typeof d.themeRowsInPool === 'object') {
      var trk = Object.keys(d.themeRowsInPool).length;
      if (trk <= 48) {
        html +=
          '<p class="search-debug-subh">themeRowsInPool</p><pre class="search-debug-tracepre">' +
          esc(JSON.stringify(d.themeRowsInPool, null, 2)) +
          '</pre>';
      } else {
        html +=
          '<p class="search-debug-subh">themeRowsInPool</p><p class="search-debug-tracepre" style="margin:0">' +
          trk +
          ' theme keys \u2014 use Copy JSON for full map.</p>';
      }
    }
    if (Array.isArray(d.fetcherStats) && d.fetcherStats.length) {
      html += '<p class="search-debug-subh">Per fetcher</p><table>';
      html += '<tr><th>fetcher</th><th>rows</th><th>calls</th><th>nonEmpty</th><th>empty</th><th>timeouts</th><th>errors</th></tr>';
      d.fetcherStats.forEach(function (fs) {
        html +=
          '<tr><td>' +
          esc(fs.fetcher) +
          '</td><td>' +
          (fs.rowsAccepted || 0) +
          '</td><td>' +
          (fs.timedQueryCalls || 0) +
          '</td><td>' +
          (fs.timedQueryNonEmpty || 0) +
          '</td><td>' +
          (fs.timedQueryEmpty || 0) +
          '</td><td>' +
          (fs.timedQueryTimeouts || 0) +
          '</td><td>' +
          (fs.timedQueryErrors || 0) +
          '</td></tr>';
      });
      html += '</table>';
    }
    if (Array.isArray(d.apiHttpTrace) && d.apiHttpTrace.length) {
      html +=
        '<p class="search-debug-subh">HTTP trace (tail)</p><pre class="search-debug-tracepre">' +
        esc(JSON.stringify(d.apiHttpTrace, null, 2)) +
        '</pre>';
    }
    if (Array.isArray(d.queryTermAudit) && d.queryTermAudit.length) {
      html +=
        '<p class="search-debug-subh">queryTermAudit (' +
        d.queryTermAudit.length +
        ' starts, newest last)</p><pre class="search-debug-tracepre">' +
        esc(JSON.stringify(d.queryTermAudit, null, 2)) +
        '</pre>';
    }
    wrap.innerHTML = html;
  }

  function copySearchDebugJson() {
    if (!lastSearchDebugPayload) return;
    var s = JSON.stringify(lastSearchDebugPayload, null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () {
        if (typeof setStatus === 'function') setStatus('Diagnostics copied to clipboard.');
      });
    } else if (typeof setStatus === 'function') {
      setStatus('Clipboard unavailable.');
    }
  }

  function downloadSearchDebugJson() {
    if (!lastSearchDebugPayload) return;
    var s = JSON.stringify(lastSearchDebugPayload, null, 2);
    var blob = new Blob([s], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'iconothica-search-debug.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  window.isSearchDebugOn = isSearchDebugOn;
  window.onSearchDebugToggle = onSearchDebugToggle;
  window.initSearchDebugToggle = initSearchDebugToggle;
  window.renderSearchDiagnostics = renderSearchDiagnostics;
  window.copySearchDebugJson = copySearchDebugJson;
  window.downloadSearchDebugJson = downloadSearchDebugJson;

  /** Hide diagnostics panel on any non-local origin. */
  function applyLocalhostGate() {
    var h = window.location.hostname;
    var isLocal = h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '';
    if (!isLocal) {
      var els = ['searchDebugDetails', 'searchDebugToggle'];
      els.forEach(function(id) {
        var el = document.getElementById(id);
        if (el) {
          el.hidden = true;
          // Also hide the parent label/row so there's no gap
          var row = el.closest('.search-debug-row, .search-debug-details');
          if (row) row.hidden = true;
        }
      });
      // Hide the whole debug row even if no child matched
      document.querySelectorAll('.search-debug-row, .search-debug-details').forEach(function(el) {
        el.hidden = true;
      });
    }
  }

  initSearchDebugToggle();
  applyLocalhostGate();
})();
