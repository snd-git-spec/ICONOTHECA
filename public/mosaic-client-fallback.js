/**
 * When /api/mosaic/next is unavailable, fetch /api/mosaic/random-term (same merged theme pools
 * as the server) then query Wikimedia Commons; Europeana only if Commons returns nothing.
 * Europeana tile URLs use the same thumbnail-by-url pattern as the Node app so <img> loads reliably.
 */
(function (global) {
  var RANDOM_TERM_PATH = '/api/mosaic/random-term';
  var FALLBACK_TERMS = [
    'illuminated manuscript', 'woodcut print', 'engraving', 'historical painting', 'medieval map'
  ];

  function shuffle(a) {
    var i = a.length, j, t;
    while (i) {
      j = Math.floor(Math.random() * i);
      t = a[--i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function randomTermUrlsToTry() {
    var urls = [];
    function add(u) { if (u && urls.indexOf(u) < 0) urls.push(u); }
    try {
      var c = sessionStorage.getItem('iconothecaMosaicOrigin');
      if (c) add(c.replace(/\/$/, '') + RANDOM_TERM_PATH);
    } catch (e) {}
    add(RANDOM_TERM_PATH);
    if (typeof window !== 'undefined' && window.__ICONOTHECA_API_ORIGIN__) {
      var b = String(window.__ICONOTHECA_API_ORIGIN__).replace(/\/$/, '');
      if (b) add(b + RANDOM_TERM_PATH);
    }
    try {
      var meta = document.querySelector('meta[name="iconotheca-api-origin"]');
      if (meta && meta.content) add(meta.content.replace(/\/$/, '') + RANDOM_TERM_PATH);
    } catch (e) {}
    try {
      var ls = localStorage.getItem('iconothecaApiOrigin');
      if (ls) add(ls.replace(/\/$/, '') + RANDOM_TERM_PATH);
    } catch (e) {}
    add('http://127.0.0.1:8000' + RANDOM_TERM_PATH);
    add('http://localhost:8000' + RANDOM_TERM_PATH);
    return urls;
  }

  function looksLikeRandomTermJson(data) {
    return data && typeof data === 'object' && data.ok === true && typeof data.term === 'string' && data.term.length > 0;
  }

  function fetchRandomTermFromServer(urls, i) {
    if (i >= urls.length) return Promise.resolve(null);
    var url = urls[i];
    return fetch(url, { credentials: 'omit', mode: 'cors' })
      .then(function (r) {
        return r.text().then(function (text) {
          var data = null;
          if (text) { try { data = JSON.parse(text); } catch (e) {} }
          if (looksLikeRandomTermJson(data)) return data;
          if (r.status === 404 || (r.ok && !looksLikeRandomTermJson(data))) return fetchRandomTermFromServer(urls, i + 1);
          return null;
        });
      })
      .catch(function () { return fetchRandomTermFromServer(urls, i + 1); });
  }

  function fetchText(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var to = ctrl && setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || 14000);
    return fetch(url, { credentials: 'omit', mode: 'cors', signal: ctrl && ctrl.signal })
      .then(function (r) { return r.text(); })
      .then(function (t) { if (to) clearTimeout(to); return t; }, function (e) { if (to) clearTimeout(to); throw e; });
  }

  function wikiWorkFromPage(page) {
    if (!page || !page.imageinfo || !page.imageinfo[0]) return null;
    var ii = page.imageinfo[0];
    if (!ii.url) return null;
    var mime = (ii.mime || '').toLowerCase();
    if (mime.indexOf('svg') >= 0 || mime.indexOf('pdf') >= 0) return null;
    var dl = ii.url;
    var th = (ii.thumburl && ii.thumburl !== ii.url) ? ii.thumburl : dl;
    var meta = ii.extmetadata || {};
    var artist = (meta.Artist && meta.Artist.value) ? String(meta.Artist.value).replace(/<[^>]+>/g, '').slice(0, 120) : '';
    var title = String(page.title || '').replace(/^File:/, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    return {
      title: title || 'Untitled',
      artist: artist || 'Unknown',
      date: '',
      source: 'Wikimedia Commons',
      description: '',
      downloadUrl: dl,
      thumbnailUrl: th,
      sourceUrl: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.title || ''),
      _mosaicClient: true
    };
  }

  function mosaicClientWikimedia(term) {
    var srLim = 28;
    var srOff = Math.floor(Math.random() * 80) * 24;
    var q = (term || 'painting') + ' filetype:bitmap -incategory:"Photographs" -incategory:"SVG files"';
    var u = 'https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=6&srlimit=' + srLim +
      '&sroffset=' + srOff + '&srsearch=' + encodeURIComponent(q) + '&format=json&origin=*';
    return fetchText(u, 14000)
      .then(function (text) {
        var d;
        try { d = JSON.parse(text); } catch (e) { return null; }
        if (!d.query || !d.query.search || !d.query.search.length) return null;
        var titles = d.query.search.map(function (s) { return s.title; });
        shuffle(titles);
        var batch = titles.slice(0, 14);
        var u2 = 'https://commons.wikimedia.org/w/api.php?action=query&titles=' +
          encodeURIComponent(batch.join('|')) + '&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=720&format=json&origin=*';
        return fetchText(u2, 14000);
      })
      .then(function (text) {
        if (!text) return null;
        var info;
        try { info = JSON.parse(text); } catch (e) { return null; }
        if (!info.query || !info.query.pages) return null;
        var pages = Object.keys(info.query.pages).map(function (k) { return info.query.pages[k]; });
        shuffle(pages);
        for (var pi = 0; pi < pages.length; pi++) {
          var w = wikiWorkFromPage(pages[pi]);
          if (w) return w;
        }
        return null;
      })
      .catch(function () { return null; });
  }

  function edPreviewUrl(item) {
    if (!item || !item.edmPreview) return '';
    var ep = item.edmPreview;
    if (Array.isArray(ep)) ep = ep[0];
    if (ep && typeof ep === 'object' && ep.url) return String(ep.url).trim();
    if (typeof ep === 'string') return ep.trim();
    return '';
  }

  /** Aligns with sources.js europeanaThumb — stable image bytes for <img>. */
  function europeanaThumbByUrl(uri) {
    if (!uri || !/^https?:\/\//i.test(uri)) return '';
    return 'https://api.europeana.eu/thumbnail/v2/url.json?uri=' + encodeURIComponent(uri) + '&type=IMAGE&size=w400';
  }

  function mosaicClientEuropeana(term) {
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query=' +
      encodeURIComponent(term || 'painting') + '&qf=TYPE:IMAGE&rows=32';
    return fetchText(url, 14000)
      .then(function (text) {
        var d;
        try { d = JSON.parse(text); } catch (e) { return null; }
        if (!d.items || !d.items.length) return null;
        shuffle(d.items);
        var i, item, raw, prev, thumb, dl;
        for (i = 0; i < d.items.length; i++) {
          item = d.items[i];
          raw = item.edmIsShownBy && item.edmIsShownBy[0] ? String(item.edmIsShownBy[0]) : '';
          prev = edPreviewUrl(item);
          if (prev && /^https?:\/\//i.test(prev) && /\.(jpe?g|png|gif|webp)(\?|$)/i.test(prev)) {
            thumb = prev;
          } else if (raw) {
            thumb = europeanaThumbByUrl(raw);
          } else {
            continue;
          }
          if (!thumb) continue;
          dl = raw && /^https?:\/\//i.test(raw) ? raw : thumb;
          return {
            title: (item.title && item.title[0]) || 'Untitled',
            artist: (item.dcCreator && item.dcCreator[0]) || 'Unknown',
            date: (item.year && item.year[0]) || '',
            source: 'Europeana',
            description: '',
            downloadUrl: dl,
            thumbnailUrl: thumb,
            sourceUrl: item.guid || '',
            _mosaicClient: true,
            _europeanaTile: true
          };
        }
        return null;
      })
      .catch(function () { return null; });
  }

  /** Wikimedia first (two tries with same term — different random page), then Europeana. */
  function tryWikiThenEuropeana(term) {
    return mosaicClientWikimedia(term).then(function (w) {
      if (w) return w;
      return mosaicClientWikimedia(term);
    }).then(function (w) {
      if (w) return w;
      return mosaicClientEuropeana(term);
    });
  }

  function tryTermList(pool, idx) {
    if (idx >= pool.length) return Promise.resolve(null);
    var term = pool[idx];
    return tryWikiThenEuropeana(term).then(function (w) {
      if (w) return w;
      return tryTermList(pool, idx + 1);
    });
  }

  /**
   * @returns {Promise<object|null>} work row or null
   */
  function mosaicClientRandomWork() {
    return fetchRandomTermFromServer(randomTermUrlsToTry(), 0)
      .then(function (ctx) {
        if (ctx && ctx.term) {
          return tryWikiThenEuropeana(ctx.term).then(function (w) {
            if (w) {
              w._theme = ctx.themeKey;
              w._themeLabel = ctx.label;
              return w;
            }
            return tryTermList(shuffle(FALLBACK_TERMS.slice()), 0);
          });
        }
        return tryTermList(shuffle(FALLBACK_TERMS.slice()), 0);
      });
  }

  /**
   * Parallel Commons searches (no server batch) — fills many tiles when /api/mosaic/batch is missing.
   */
  function mosaicClientBatchWorks(n) {
    var count = Math.max(8, Math.min(32, n || 20));
    var terms = [];
    var pool = FALLBACK_TERMS.slice();
    shuffle(pool);
    var i;
    for (i = 0; i < count; i++) {
      terms.push(pool[i % pool.length] + ' engraving');
    }
    return Promise.all(terms.map(function (t) {
      return mosaicClientWikimedia(t);
    })).then(function (rows) {
      return rows.filter(Boolean);
    });
  }

  global.mosaicClientRandomWork = mosaicClientRandomWork;
  global.mosaicClientBatchWorks = mosaicClientBatchWorks;
})(typeof window !== 'undefined' ? window : this);
