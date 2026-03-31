'use strict';

// ── Wikimedia rate-limiter ────────────────────────────────────────────────────
// Previously: strictly one fetch every 800ms. Multi-theme × all sources queued *thousands* of wiki
// calls; `timedQueryInstrumented` in search.js starts its timeout when the task *enters* the queue, so
// jobs #50–#500 hit the timer before HTTP ever started → [] for almost every Wikimedia query (1 Commons
// image in the grid). Use a small parallel pool + short stagger so the queue drains before timeouts fire.
var _wikiQueue = [];
var _wikiActive = 0;
var WIKI_MAX_PARALLEL = 12;
var WIKI_STAGGER_MS = 65;
function wikiRateLimit(fn) {
  return new Promise(function(resolve, reject) {
    _wikiQueue.push({ fn: fn, resolve: resolve, reject: reject });
    _wikiPump();
  });
}
function _wikiPump() {
  while (_wikiActive < WIKI_MAX_PARALLEL && _wikiQueue.length) {
    _wikiActive++;
    var job = _wikiQueue.shift();
    job.fn().then(job.resolve, job.reject).finally(function() {
      _wikiActive--;
      setTimeout(_wikiPump, WIKI_STAGGER_MS);
    });
  }
}

// Smithsonian DEMO_KEY is aggressively rate-limited; serialize + backoff to reduce 429 empty grids.
var _siQueue = [];
var _siActive = 0;
var SI_MAX_PARALLEL = 1;
var SI_STAGGER_MS = 1100;
function siRateLimit(fn) {
  return new Promise(function(resolve, reject) {
    _siQueue.push({ fn: fn, resolve: resolve, reject: reject });
    _siPump();
  });
}
function _siPump() {
  while (_siActive < SI_MAX_PARALLEL && _siQueue.length) {
    _siActive++;
    var job = _siQueue.shift();
    job.fn().then(job.resolve, job.reject).finally(function() {
      _siActive--;
      setTimeout(_siPump, SI_STAGGER_MS);
    });
  }
}

var HTTP_BROWSER_UA = 'Mozilla/5.0 (compatible; ICONOTHICA/1.0; +https://www.artic.edu/open-access/public-api)';
var JSON_ACCEPT = { Accept: 'application/json', 'User-Agent': HTTP_BROWSER_UA };

function shuffle(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function cleanWikiMeta(str) {
  if (!str) return '';
  var cut = str.search(/<(div|table|p|ul|ol)\b/i);
  if (cut > 0) str = str.slice(0, cut);
  str = str.replace(/<[^>]+>/g, '');
  str = str.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
           .replace(/&quot;/g, '"').replace(/&#(\d+);/g, function(_, n){ return String.fromCharCode(+n); })
           .replace(/&nbsp;/g, ' ');
  return str.replace(/\s+/g, ' ').trim();
}

// Node 22 native fetch — no proxy wrapper needed for server-side API calls
var _apiDebugSink = null;
function setApiDebugSink(fn) {
  _apiDebugSink = typeof fn === 'function' ? fn : null;
}
function clearApiDebugSink() {
  _apiDebugSink = null;
}
function fetchWithTimeout(url, ms, headers) {
  var t0 = Date.now();
  var host = '';
  try {
    host = new URL(String(url)).hostname;
  } catch (e) {}
  var init = { signal: AbortSignal.timeout(ms) };
  if (headers && typeof headers === 'object') init.headers = headers;
  return fetch(url, init)
    .then(function(r) {
      if (_apiDebugSink) {
        try {
          _apiDebugSink({ host: host, status: r.status, ok: r.ok, ms: Date.now() - t0 });
        } catch (e) {}
      }
      return r;
    })
    .catch(function(err) {
      if (_apiDebugSink) {
        try {
          _apiDebugSink({ host: host, error: err && err.name ? err.name : String(err), ms: Date.now() - t0 });
        } catch (e) {}
      }
      return Promise.reject(err);
    });
}
// Inner per-request caps (5–7s) were aborting while outer timedQuery still had budget — looked like empty APIs.
var HTTP_MS = 14000;
var HTTP_MS_MET_OBJECT = 12000;

/** Set from search.js during bulk + desperate phases — relaxes strict year/date gates on aggregators. */
var _bulkDesperateRelax = false;
function setBulkDesperateRelax(v) {
  _bulkDesperateRelax = !!v;
}

// Wikimedia-only fetch — serialised through the rate limiter above
function wikiApiFetch(url, ms) {
  return wikiRateLimit(function() { return fetchWithTimeout(url, ms); });
}

/**
 * Wikimedia APIs occasionally return non-JSON HTML (e.g. throttling/interstitial pages) with a 200.
 * Parse defensively and surface a synthetic 429 to the apiDebugSink so the search layer can back off.
 */
async function wikiApiFetchJson(url, ms) {
  var r = await wikiApiFetch(url, ms);
  var host = '';
  try { host = (new URL(url)).host; } catch (e) {}
  var text = '';
  try {
    text = await r.text();
  } catch (e) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    if (_apiDebugSink && host) {
      try {
        // Common body: "You are making too many requests" (HTML/plain), seen as JSON parse error "Unexpected token 'Y'".
        _apiDebugSink({ host: host, status: 429, ok: false, synthetic: true, ms: 0 });
      } catch (e2) {}
    }
    return null;
  }
}

// Image URLs that need proxying for the browser to load them
// (Wikimedia TIFF thumbnails, etc.).  The server returns /proxy?url=...
// and the browser loads through our proxy route.
//
// Art Institute of Chicago IIIF is **not** proxied: Cloudflare blocks
// non-browser server requests (403), and the browser can load artic.edu
// IIIF URLs directly (no CORS issue for <img>).
function proxyImageUrl(url) {
  return '/proxy?url=' + encodeURIComponent(url);
}

/**
 * Wikimedia Commons / upload.wikimedia.org — direct <img src> from third-party pages often shows blank
 * (Referrer / hotlink policy, strict tracking protection, CORP quirks). Same-origin /proxy matches Europeana.
 */
function wikimediaImageProxyUrl(url) {
  if (!url || typeof url !== 'string') return url;
  var lower = url.toLowerCase();
  if (lower.indexOf('upload.wikimedia.org') !== -1) return proxyImageUrl(url);
  if (lower.indexOf('commons.wikimedia.org') !== -1 && lower.indexOf('special:filepath') !== -1) {
    return proxyImageUrl(url);
  }
  return url;
}

// Europeana thumbnail CDN (fallback when Search API does not supply edmPreview).
function europeanaThumb(url) {
  if (!url) return '';
  return 'https://api.europeana.eu/api/v2/thumbnail-by-url.json?uri=' + encodeURIComponent(url) + '&type=IMAGE';
}

/**
 * Same-origin /proxy for api.europeana.eu — avoids Firefox/uBlock blocking third-party thumbnail
 * requests; server resolves JSON/302 to image bytes (see server.js handleProxy).
 */
function europeanaSameOriginThumb(u) {
  if (!u) return '';
  return /api\.europeana\.eu/i.test(u) ? proxyImageUrl(u) : u;
}

/**
 * Prefer direct HTTPS image URLs in the UI — direct IIIF/JPEG links load reliably in <img>.
 * Europeana thumbnail API URLs are proxied so <img> receives image/* bytes.
 */
function europeanaDisplayThumb(edmUrl) {
  if (!edmUrl) return '';
  var u = String(edmUrl).trim();
  var lower = u.toLowerCase();
  if (!/^https:\/\//i.test(u)) return europeanaSameOriginThumb(europeanaThumb(u));
  // German digitization hosts often block or CORP-reject cross-origin <img>; same-origin /proxy matches Europeana thumbs.
  var germanHotlink = /fotothek\.|slub-dresden\.|digitale-sammlungen\.|deutsche-digitale|bsb-muenchen\.|sammlungen\.|lbimages\.|museen-in-bayern/i.test(lower);
  if (germanHotlink) return proxyImageUrl(u);
  if (/(?:\.(jpg|jpeg|png|gif|webp|tif|tiff))(?:\?|$)/i.test(lower) || /\/image\/|iiif|\/iiif\//i.test(lower))
    return u;
  return europeanaSameOriginThumb(europeanaThumb(u));
}

/** Extract first preview URL from Europeana Search API (rich profile shape varies). */
function edPreviewFirst(item) {
  if (!item || !item.edmPreview) return '';
  var ep = item.edmPreview;
  if (Array.isArray(ep)) ep = ep[0];
  if (ep && typeof ep === 'object' && ep.url) return String(ep.url).trim();
  if (typeof ep === 'string') return ep.trim();
  return '';
}

/** Prefer API-provided preview URL (direct image); else build thumb from edmIsShownBy. */
function europeanaRowThumb(item) {
  var raw = edPreviewFirst(item);
  if (raw && /^https?:\/\//i.test(raw)) return europeanaSameOriginThumb(raw);
  if (!item || !item.edmIsShownBy || !item.edmIsShownBy[0]) return '';
  return europeanaDisplayThumb(item.edmIsShownBy[0]);
}

/**
 * Lightbox / “full” display URL — must load in <img> in the browser.
 * Raw edmIsShownBy often 403s with Referer (hotlink); grid cards may still work via edmPreview thumbnailUrl.
 * Always prefer Europeana’s thumbnail-by-url service + /proxy (same as server-side resolution in handleProxy).
 */
function europeanaRowDownloadUrl(item) {
  if (!item || !item.edmIsShownBy || !item.edmIsShownBy[0]) return europeanaRowThumb(item);
  var raw = item.edmIsShownBy[0];
  var viaApi = europeanaSameOriginThumb(europeanaThumb(raw));
  if (viaApi) return viaApi;
  return europeanaDisplayThumb(raw);
}

// Some Europeana edmIsShownBy URLs are non-image download endpoints that require
// sessions/authentication, or ASP.NET pages that return 405/errors.
// Filter these out before building results.
var BAD_EU_URL_RE = /stiahnut|\/download\b|getfile|\.aspx\?|imageproxy\/proxy\.aspx|\/attachment\/|\/export\?|content-disposition|\/getbild\?/i;
function isUsableEuropeanaImageUrl(url) {
  if (!url) return false;
  if (BAD_EU_URL_RE.test(url)) return false;
  // Must look like a direct image path (has image extension, or known CDN patterns)
  // Accept anything ending in common image extensions or from known image CDNs
  var lower = url.toLowerCase();
  var hasExt = /\.(jpg|jpeg|png|gif|tif|tiff|webp)(\?|$)/.test(lower);
  var knownCdn = lower.indexOf('iiif') !== -1 || lower.indexOf('images.') !== -1
              || lower.indexOf('/image/') !== -1 || lower.indexOf('cdn.') !== -1
              || lower.indexOf('media.') !== -1;
  // Also allow well-known museum domains regardless of extension
  var knownDomain = /fotothek\.|slub-dresden\.|palazzomadama\.|gallica\.|bnf\.fr|kb\.nl|rijksmuseum\.|wellcome\.|digitalt\.museum|kulturarv\.|lbimages\.|digi\.vatlib|wellcomecollection|deutsche-digitale|digitale-sammlungen|sammlungen\.|bsb-muenchen|museen-in-bayern|natmus\.dk|smk\.dk/i.test(lower);
  return hasExt || knownCdn || knownDomain;
}

function cleanUrl(url) {
  if (!url) return '';
  if (url.toLowerCase().indexOf('/proxy?url=') === 0) {
    try { return decodeURIComponent(url.slice('/proxy?url='.length)); } catch(e) {}
  }
  return url;
}

/** Normalised URL key for cross-search dedup (matches bucket-pool multi-archive path). */
function imageUrlFingerprint(raw) {
  if (!raw) return '';
  var u = cleanUrl(String(raw).trim()).toLowerCase();
  var q = u.indexOf('?');
  if (q >= 0) u = u.slice(0, q);
  return u.slice(0, 100);
}

// ── API FETCHERS ─────────────────────────────────────────

// Met returns 403 for many datacenter / non-browser clients; avoid burning ~300ms per query for the rest of the run.
var _metCollectionApiForbidden = false;

async function fetchMet(term, n) {
  try {
    if (_metCollectionApiForbidden) return [];
    var s=await fetchWithTimeout('https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&isPublicDomain=true&q='+encodeURIComponent(term), HTTP_MS).then(function(r){
      if (r.status === 403) {
        _metCollectionApiForbidden = true;
        console.warn('Met collection API returned 403 — skipping further Met queries this process');
      }
      if (!r.ok) return {objectIDs:null};
      return r.json();
    });
    if (!s.objectIDs||!s.objectIDs.length) return [];
    // Never discard hits just because total matches is huge — the API still returns a finite
    // objectID list; skipping here caused "0 results" for common terms (e.g. "japanese", "buddhist").
    // Randomise the starting slice so repeat searches yield different items
    var allIds=s.objectIDs.slice(); shuffle(allIds);
    // Was hard-capped at 14 object fetches — with large `n` from bulk search that meant thousands of
    // distinct queries still only ever *materialised* ~14 Met images each, then global per-search URL
    // dedup collapsed the pool. Scale up with requested row cap (bounded for latency).
    var maxFetch = Math.min(Math.max(16, Math.min(n * 2, 56)), allIds.length);
    var idStart = Math.floor(Math.random() * Math.max(1, allIds.length - maxFetch + 1));
    var ids = allIds.slice(idStart, idStart + maxFetch);
    var promises=ids.map(function(id){
      return fetchWithTimeout('https://collectionapi.metmuseum.org/public/collection/v1/objects/'+id, HTTP_MS_MET_OBJECT)
        .then(function(r){ return r.ok?r.json():null; }).catch(function(){return null;});
    });
    var objects=await Promise.all(promises);
    var results=[];
    objects.forEach(function(o){
      if (!o||!o.primaryImage||results.length>=n) return;
      results.push({title:o.title||'Untitled',artist:o.artistDisplayName||'Unknown',date:o.objectDate||'',source:'Metropolitan Museum',medium:o.medium||'',description:[o.medium,o.classification].filter(Boolean).join(' · '),downloadUrl:o.primaryImage,thumbnailUrl:o.primaryImage,sourceUrl:o.objectURL||''});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchChicago(term, n) {
  try {
    var base = 'https://api.artic.edu/api/v1/artworks/search?q='+encodeURIComponent(term)+'&limit='+(n*4)+'&fields=id,title,artist_display,date_display,medium_display,image_id,is_public_domain';
    var page = Math.floor(Math.random()*6)+1; // pages 1-6
    var r1 = await fetchWithTimeout(base+'&page='+page, HTTP_MS, JSON_ACCEPT);
    if (!r1.ok) r1 = await fetchWithTimeout(base+'&page=1', HTTP_MS, JSON_ACCEPT);
    var d = r1.ok ? await r1.json() : null;
    if (!d || !d.data || !d.data.length) {
      var r2 = await fetchWithTimeout(base+'&page=1', HTTP_MS, JSON_ACCEPT);
      d = r2.ok ? await r2.json() : null;
    }
    if (!d || !d.data) return [];
    var items=d.data.filter(function(o){return o.image_id && o.is_public_domain;}); shuffle(items);
    return items.slice(0,n).map(function(o){
      var iiifBase = 'https://www.artic.edu/iiif/2/' + o.image_id;
      // Use !843,843 (fit-within) so small-format prints (hashira-e etc.) don't trigger
      // Cantaloupe's "scale in excess of 100%" rejection. full/full gives native resolution.
      // Direct HTTPS URLs — do not proxyImageUrl (Cloudflare blocks server-side IIIF fetch).
      return {title:o.title||'Untitled',artist:o.artist_display||'Unknown',date:o.date_display||'',source:'Art Institute of Chicago',description:o.medium_display||'',downloadUrl:iiifBase+'/full/full/0/default.jpg',thumbnailUrl:iiifBase+'/full/!843,843/0/default.jpg',sourceUrl:'https://www.artic.edu/artworks/'+o.id};
    });
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchCleveland(term, n) {
  try {
    var skip = Math.floor(Math.random()*8)*n; // random offset: 0, n, 2n … 7n
    var d=await fetchWithTimeout('https://openaccess-api.clevelandart.org/api/artworks/?q='+encodeURIComponent(term)+'&has_image=1&cc0=1&limit='+(n*4)+'&skip='+skip, HTTP_MS).then(function(r){return r.json();});
    if (!d.data||!d.data.length) // retry from beginning if random offset empty
      d=await fetchWithTimeout('https://openaccess-api.clevelandart.org/api/artworks/?q='+encodeURIComponent(term)+'&has_image=1&cc0=1&limit='+(n*4), HTTP_MS).then(function(r){return r.json();});
    if (!d.data) return [];
    var items=d.data.slice(); shuffle(items);
    var results=[];
    items.forEach(function(o){
      if (results.length>=n) return;
      var full=(o.images&&o.images.print&&o.images.print.url)||(o.images&&o.images.full&&o.images.full.url)||(o.images&&o.images.web&&o.images.web.url)||null;
      if (!full) return;
      results.push({title:o.title||'Untitled',artist:(o.creators&&o.creators[0]&&o.creators[0].description)||'Unknown',date:o.creation_date||'',medium:o.technique||'',source:'Cleveland Museum of Art',description:[o.technique,o.type].filter(Boolean).join(' · '),downloadUrl:full,thumbnailUrl:(o.images&&o.images.web&&o.images.web.url)||full,sourceUrl:'https://www.clevelandart.org/art/'+o.accession_number});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchHarvard(term, n) {
  // Harvard Art Museums API key expired; original Europeana DATA_PROVIDER filter
  // returns 0 items (Harvard not indexed in Europeana). Using Europeana Germany
  // (Deutsche Fotothek / Bayerische Staatsbibliothek) at page 2 to complement fetchBSB.
  try {
    var start = Math.floor(Math.random() * 5) * n + n + 1; // random offset past BSB's first page
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+start;
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      // Fallback: broad Europeana at same offset
      var d2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(term)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start, HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!d2.items||!d2.items.length) return [];
      d = d2;
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'German Collections (BSB)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchHarvard error:",e.message||e);return [];}
}

async function fetchWellcome(term, n) {
  try {
    var wPage = Math.floor(Math.random()*6)+1; // pages 1-6
    var d=await fetchWithTimeout('https://api.wellcomecollection.org/catalogue/v2/works?query='+encodeURIComponent(term)+'&workType=k&availabilities=online&pageSize='+(n*4)+'&page='+wPage, HTTP_MS).then(function(r){return r.json();});
    if (!d.results||!d.results.length) // retry page 1 if random page empty
      d=await fetchWithTimeout('https://api.wellcomecollection.org/catalogue/v2/works?query='+encodeURIComponent(term)+'&workType=k&availabilities=online&pageSize='+(n*4), HTTP_MS).then(function(r){return r.json();});
    if (!d.results) return [];
    var items=d.results.filter(function(w){return w.thumbnail&&w.thumbnail.url;}); shuffle(items);
    // Wellcome has very rich descriptions that cause false matches - prefer title matches
    items.sort(function(a,b){
      var at = (a.title||'').toLowerCase(), bt = (b.title||'').toLowerCase();
      var tl = term.toLowerCase();
      var aMatch = tl.split(' ').filter(function(w){return w.length>4;}).some(function(w){return at.indexOf(w)!==-1;});
      var bMatch = tl.split(' ').filter(function(w){return w.length>4;}).some(function(w){return bt.indexOf(w)!==-1;});
      return (bMatch?1:0) - (aMatch?1:0);
    });
    var results=[];
    items.slice(0,n).forEach(function(w){
      var thumb=w.thumbnail.url;
      // Wellcome IIIF: replace the size segment (e.g. 400, or !200,200) with "max"
      // Correct format: /image/ID/{region}/{size}/{rotation}/{quality}.{format}
      // e.g. https://iiif.wellcomecollection.org/image/V0024919/full/max/0/default.jpg
      var full = thumb.replace('iiif.wellcomecollection.org/thumbs/','iiif.wellcomecollection.org/image/').replace(/\/full\/[^/]+\//,'/full/max/');
      if (full === thumb || !full.includes('/image/')) full = thumb;
      results.push({title:w.title||'Untitled',artist:(w.contributors&&w.contributors[0]&&w.contributors[0].agent&&w.contributors[0].agent.label)||'Unknown',date:(w.production&&w.production[0]&&w.production[0].label)||'',source:'Wellcome Collection',description:(w.description||'').slice(0,200),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://wellcomecollection.org/works/'+w.id});
    });
    return results;
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchRijks(term, n, themeKey) {
  // Rijksmuseum JSON Collection API (v1) was retired (HTTP 410) in 2025.
  // We fall back to Europeana filtered to Rijksmuseum as data provider,
  // which returns the same open-access works in JSON format.
  try {
    var q = encodeURIComponent(term) + '&qf=DATA_PROVIDER:"Rijksmuseum"';
    var rijksStart = Math.floor(Math.random()*8)*n;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+q
      +'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+(rijksStart+1);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) return [];
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      // Skip clearly modern dates
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Rijksmuseum',
        description: '',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchRijks error:",e.message||e);return [];}
}

// Category overrides for Wikimedia - themes where category search is better than keyword
var WIKIMEDIA_CATEGORIES = {
  // African & Pacific (existing)
  diaspora:      ['Haitian_Vodou_art','Voodoo','Vodou_flags','Haitian_art','African_diaspora_art','Nkisi','Veve','Santería'],
  west_african:  ['Benin_Bronzes','Yoruba_art','Akan_art','Dogon_art','West_African_art','African_art'],
  central_african:['Kongo_art','Kuba_art','African_art'],
  aboriginal:    ['Aboriginal_Australian_art','Dreamtime','Indigenous_Australian_art'],
  polynesian:    ['Māori_art','Hawaiian_art','Pacific_Island_art'],
  // Jewish mysticism — avoid 'Zohar' and 'Merkabah_mysticism' which pull in
  // scholar portraits and documentary photos rather than kabbalistic art
  kabbalah:      ['Sephirot','Tree_of_life_(Kabbalah)','Kabbalistic_diagrams','Jewish_mysticism','Kabbalah','Amulets_(Judaism)'],
  // Prehistoric & rock art — huge Wikimedia corpus of public-domain photos
  prehistoric:   ['Cave_paintings','Prehistoric_art','Venus_figurines','Rock_art','Parietal_art','Paleolithic_art','Petroglyphs','Rupestrian_art'],
  // ── High-volume mainstream themes (added to maximise result counts) ──────────
  astrology:     ['Astronomical_charts','Star_atlases','Celestial_maps','Zodiac_in_art',
                  'Astrolabes','Armillary_spheres','Historical_astronomical_images',
                  'Constellation_maps','Celestial_globes'],
  alchemy:       ['Alchemy_in_art','Alchemical_symbols','Splendor_Solis',
                  'Alchemical_manuscripts','Heinrich_Khunrath','Michael_Maier'],
  manuscripts:   ['Illuminated_manuscripts','Book_of_Hours','Medieval_manuscripts',
                  'Illuminated_Haggadah','Persian_illuminated_manuscripts'],
  bestiaries:    ['Medieval_bestiaries','Physiologus'],
  anatomy:       ['Anatomical_illustrations','Andreas_Vesalius',
                  'History_of_anatomy_illustrations'],
  maps:          ['Old_maps','Portolan_charts','Historical_maps','Mappa_mundi',
                  'Antique_world_maps'],
  botanical:     ['Botanical_illustrations','Botanical_art','Maria_Sibylla_Merian'],
  zoological:    ['Natural_history_illustrations','Historia_Naturalis',
                  'Natural_history_engravings'],
  mythology:     ['Classical_mythology_in_art',"Ovid's_Metamorphoses_in_art",
                  'Greek_mythology_in_art','Roman_mythology_in_art'],
  monsters:      ['Monsters_in_art','Dragons_in_art','Mythical_creatures_in_art',
                  'Sea_monsters_in_art'],
  engraving:     ['Old_Master_prints','Albrecht_Dürer','Rembrandt_etchings',
                  'Engraving_(printmaking)'],
  emblem:        ['Emblem_books','Andrea_Alciato'],
  vanitas:       ['Vanitas','Memento_mori','Danse_macabre'],
  saints:        ['Hagiography','Angels_in_Christian_art','Archangels_in_art'],
  medieval:      ['Gothic_art','Romanesque_art','Medieval_art'],
  witchcraft:    ['Witchcraft_in_art','Francisco_Goya_prints','Los_Caprichos'],
  symbolism:     ['Symbolism_(art)','Gustave_Moreau','Odilon_Redon','Pre-Raphaelite_Brotherhood'],
  art_nouveau:   ['Art_Nouveau','Alphonse_Mucha','Aubrey_Beardsley'],
  visionary:     ['William_Blake','Francisco_Goya','Surrealism'],
  apocalypse:    ['Book_of_Revelation_in_art','Apocalypse_manuscripts','Beatus_manuscripts'],
  funerary:      ['Ancient_Egyptian_funerary_objects','Sarcophagi','Mummies'],
  // ── Esoteric / occult ─────────────────────────────────────────────────────────
  hermetic:      ['Robert_Fludd','Hermes_Trismegistus','Hermeticism','Heinrich_Cornelius_Agrippa'],
  rosicrucian:   ['Rosicrucian','Johann_Valentin_Andreae','Salon_de_la_Rose+Croix','Fama_fraternitatis'],
  gnostic:       ['Abraxas','Mithraic_art','Gnosticism','Orphism_(religion)'],
  theosophy:     ['Theosophy','Helena_Blavatsky','Annie_Besant','Éliphas_Lévi'],
  natural_magic: ['Heinrich_Cornelius_Agrippa','Giambattista_della_Porta','Paracelsus'],
  ceremonial:    ['Grimoires','John_Dee','Key_of_Solomon'],
  freemasonry:   ['Freemasonry','Masonic_symbols','Tracing_boards'],
  demonology:    ['Christian_demonology','Angels_in_art','Demons_in_art'],
  divination:    ['Tarot','Tarot_cards','Chiromancy'],
  // ── Art traditions ────────────────────────────────────────────────────────────
  slavic:        ['Ivan_Bilibin','Viktor_Vasnetsov','Slavic_mythology_in_art','Russian_folk_art','Russian_lubok'],
  shinto:        ['Shinto_art','Japanese_mythology_in_art','Kami'],
  sikh:          ['Sikh_art','Guru_Nanak'],
  sufi:          ['Sufism_in_art','Rumi','Islamic_mysticism'],
  // ── Jewish mysticism ──────────────────────────────────────────────────────────
  kabbalah:      ['Sephirot','Tree_of_life_(Kabbalah)','Kabbalistic_diagrams',
                  'Jewish_mysticism','Kabbalah','Amulets_(Judaism)'],
  // ── Indigenous traditions ─────────────────────────────────────────────────────
  mandaean:      ['Mandaeism','Incantation_bowls','Aramaic_incantation_bowls'],
  yazidi:        ['Yazidis','Peacock_Angel','Bektashi_Order'],
  amazonian:     ['Tupinambá_people','Marajó_ceramic','Featherwork','Amazon_indigenous_peoples','Kayapó_people'],
  melanesian:    ['Oceanic_art','Melanesian_art','Asmat_people','Sepik_River'],
  steppe_nomad:  ['Migration_Period_art','Scythian_art','Ordos_culture','Eurasian_nomads'],
  // ── Prehistoric ───────────────────────────────────────────────────────────────
  prehistoric:   ['Cave_paintings','Prehistoric_art','Venus_figurines','Rock_art',
                  'Parietal_art','Paleolithic_art','Petroglyphs','Rupestrian_art'],
  // ── African & Pacific (existing) ──────────────────────────────────────────────
  diaspora:      ['Haitian_Vodou_art','Voodoo','Vodou_flags','Haitian_art','African_diaspora_art','Nkisi','Veve','Santería'],
  west_african:  ['Benin_Bronzes','Yoruba_art','Akan_art','Dogon_art','West_African_art','African_art'],
  central_african:['Kongo_art','Kuba_art','African_art'],
  aboriginal:    ['Aboriginal_Australian_art','Dreamtime','Indigenous_Australian_art'],
  polynesian:    ['Māori_art','Hawaiian_art','Pacific_Island_art'],
};

async function fetchWikimedia(term, n) {
  try {
    // Hard exclusions — modern photography and digital media
    var BAD_CATS = ['photographs taken','flickr','digital art','computer art','svg files',
      'screenshots','contemporary photographs','color photographs','black and white photographs',
      'photographs by','photos by'];
    var BAD_NAMES = ['foto_','_foto_','photo_by_','foto_by_'];

    // Search with bitmap filter and exclude photograph categories
    var q = term + ' -incategory:"Photographs" -incategory:"SVG files" filetype:bitmap';
    // Random offset so repeat terms / section-wide searches don't all pull the same first page of hits
    // (per-search URL dedup then discarded everything else as "duplicate").
    var srLim = Math.min(50, Math.max(20, n * 4));
    var srOff = Math.floor(Math.random() * (_bulkDesperateRelax ? 42 : 28)) * 40;
    var d = await wikiApiFetchJson('https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch='+encodeURIComponent(q)+'&srnamespace=6&srlimit='+srLim+'&sroffset='+srOff+'&format=json&origin=*', HTTP_MS);
    if (!d) return [];
    if (!d.query||!d.query.search||!d.query.search.length) {
      // Fallback: search without category exclusions
      d = await wikiApiFetchJson('https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch='+encodeURIComponent(term)+'+filetype:bitmap&srnamespace=6&srlimit='+srLim+'&sroffset='+srOff+'&format=json&origin=*', HTTP_MS);
    }
    if (!d) return [];
    if (!d.query||!d.query.search||!d.query.search.length) return [];

    // One imageinfo round-trip per search when possible: multi-batch walks (14 titles × many chunks) each
    // hit the global wiki queue serially → section-wide runs exceeded ~90s (debug 21). Use a random
    // contiguous window up to 50 titles (API limit) for diversity; second window only in desperate/bulk relax.
    var poolTitles = d.query.search.map(function(r) { return r.title; });
    var wikiDateCutoff = _bulkDesperateRelax ? 1995 : 1960;
    function rowFromWikiPage(page) {
      if (!page.imageinfo || !page.imageinfo[0]) return null;
      var ii = page.imageinfo[0];
      if (!ii.url) return null;
      var mime = (ii.mime||'').toLowerCase();
      if (mime.indexOf('svg') !== -1) return null;
      if (mime.indexOf('pdf') !== -1 || mime.indexOf('djvu') !== -1) return null;
      var isTiff = mime.indexOf('tiff') !== -1 || mime.indexOf('tif') !== -1;
      if (isTiff && (!ii.thumburl || ii.thumburl === ii.url)) return null;
      if (!ii.width || ii.width < 1000) return null;

      var meta = ii.extmetadata || {};
      var dateStr = (meta.DateTimeOriginal&&meta.DateTimeOriginal.value)||'';
      var yr = dateStr.match(/(19[6-9][0-9]|20[0-9][0-9])/);
      if (yr && parseInt(yr[1], 10) > wikiDateCutoff) return null;

      var cats = (page.categories||[]).map(function(cat){ return cat.title.toLowerCase(); });
      if (cats.some(function(cat){
        return BAD_CATS.some(function(b){ return cat.indexOf(b) !== -1; });
      })) return null;

      var fname = (page.title||'').toLowerCase();
      if (BAD_NAMES.some(function(b){ return fname.indexOf(b) !== -1; })) return null;

      var lic = ((meta.LicenseShortName&&meta.LicenseShortName.value)||'').toLowerCase();
      var restricted = lic && lic.indexOf('pd') === -1 && lic.indexOf('cc') === -1 &&
                       lic.indexOf('public') === -1 && lic.indexOf('free') === -1 &&
                       lic !== '';
      if (restricted) return null;

      var rawThumb = ii.thumburl || '';
      var isThumbSameAsFull = rawThumb && rawThumb === ii.url;
      var fname_raw = (page.title||'').replace('File:','').replace(/ /g,'_');
      var fname_enc = encodeURIComponent(fname_raw);
      var fallbackThumb = 'https://commons.wikimedia.org/wiki/Special:FilePath/'+fname_enc+'?width=800';
      var thumbUrl = (rawThumb && !isThumbSameAsFull) ? rawThumb : fallbackThumb;
      var dlUrl = (isTiff && rawThumb && !isThumbSameAsFull) ? rawThumb : ii.url;

      return {
        title: (page.title||'').replace('File:','').replace(/\.\w+$/,'').replace(/_/g,' '),
        artist: cleanWikiMeta((meta.Artist&&meta.Artist.value)||'Unknown').slice(0,100),
        date: dateStr.slice(0,50),
        source: 'Wikimedia Commons',
        description: cleanWikiMeta((meta.ImageDescription&&meta.ImageDescription.value)||'').slice(0,200),
        downloadUrl: wikimediaImageProxyUrl(dlUrl),
        thumbnailUrl: wikimediaImageProxyUrl(thumbUrl),
        sourceUrl: 'https://commons.wikimedia.org/wiki/'+encodeURIComponent(page.title||'')
      };
    }

    function collectFromTitles(titleSlice) {
      if (!titleSlice || !titleSlice.length) return Promise.resolve([]);
      return wikiApiFetchJson('https://commons.wikimedia.org/w/api.php?action=query&titles='+encodeURIComponent(titleSlice.join('|'))+'&prop=imageinfo|categories&iiprop=url|size|mime|extmetadata&iiurlwidth=800&clshow=!hidden&cllimit=20&format=json&origin=*', HTTP_MS).then(function(info) {
        var out = [];
        if (!info || !info.query || !info.query.pages) return out;
        var pages = Object.values(info.query.pages);
        shuffle(pages);
        for (var pi = 0; pi < pages.length && out.length < n; pi++) {
          var row = rowFromWikiPage(pages[pi]);
          if (row) out.push(row);
        }
        return out;
      });
    }

    var win = Math.min(50, poolTitles.length, Math.max(Math.min(n * 3, 45), 22));
    var maxStart = Math.max(0, poolTitles.length - win);
    var start = maxStart === 0 ? 0 : Math.floor(Math.random() * (maxStart + 1));
    var sliceA = poolTitles.slice(start, start + win);
    var results = await collectFromTitles(sliceA);

    if (results.length < n && _bulkDesperateRelax && poolTitles.length > win) {
      var startB = Math.min(maxStart, start + Math.max(1, Math.floor(win / 3)));
      if (startB === start && maxStart > 0) startB = (start + 1) % (maxStart + 1);
      var sliceB = poolTitles.slice(startB, startB + win);
      if (sliceB.length) {
        var more = await collectFromTitles(sliceB);
        for (var mi = 0; mi < more.length && results.length < n; mi++) {
          results.push(more[mi]);
        }
      }
    }

    shuffle(results);
    return results;
  } catch(e){ console.warn("fetchWikimedia error:", e.message||e); return []; }
}

async function fetchWikimediaCategory(category, n) {
  try {
    // Same photo/modern-content exclusions as fetchWikimedia
    var CAT_BAD_CATS = ['photographs taken','flickr','digital art','computer art','svg files',
      'screenshots','contemporary photographs','color photographs','black and white photographs',
      'photographs by','photos by','people by','portraits of','living people',
      'born ','died ','israeli people','jewish people','american people'];
    var CAT_BAD_NAMES = ['foto_','_foto_','photo_by_','foto_by_','portrait_of_','_sitting_',
      '_learning_','_reading_','_at_'];

    var url = 'https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:'+encodeURIComponent(category)+'&cmtype=file&cmlimit='+(n*4)+'&cmnamespace=6&format=json&origin=*';
    var d = await wikiApiFetchJson(url, HTTP_MS);
    if (!d || !d.query || !d.query.categorymembers) return [];
    // Only bitmap image filenames; pre-filter obvious photo filenames
    var members = d.query.categorymembers.filter(function(m){
      if (!/\.(jpg|jpeg|png|webp)$/i.test(m.title)) return false;
      var tl = m.title.toLowerCase();
      return !CAT_BAD_NAMES.some(function(b){ return tl.indexOf(b) !== -1; });
    });
    shuffle(members);
    if (!members.length) return [];
    var needWin = Math.min(members.length, Math.max(n * 4, 16));
    var maxStart = Math.max(0, members.length - needWin);
    var cStart = maxStart === 0 ? 0 : Math.floor(Math.random() * (maxStart + 1));
    var winMem = members.slice(cStart, cStart + needWin);
    var titles = winMem.slice(0, n * 3).map(function(m){return m.title;}).join('|');
    // Fetch categories alongside imageinfo so we can apply CAT_BAD_CATS filtering
    var info = await wikiApiFetchJson(
      'https://commons.wikimedia.org/w/api.php?action=query&titles='+encodeURIComponent(titles)+
      '&prop=imageinfo|categories&iiprop=url|size|mime|extmetadata&iiurlwidth=800&clshow=!hidden&cllimit=15&format=json&origin=*',
      HTTP_MS);
    var pages = (info.query && info.query.pages) ? Object.values(info.query.pages) : [];
    var results = [];
    pages.forEach(function(p){
      if (!p.imageinfo||!p.imageinfo[0]) return;
      var ii = p.imageinfo[0];
      if (!ii.url) return;
      // Skip non-bitmap formats
      var mime = (ii.mime||'').toLowerCase();
      if (mime.indexOf('svg') !== -1 || mime.indexOf('tiff') !== -1 ||
          mime.indexOf('pdf') !== -1 || mime.indexOf('djvu') !== -1) return;
      // Hi-res only
      if (!ii.width || ii.width < 1000) return;
      // Category check — reject modern photography and portrait categories
      var cats = (p.categories||[]).map(function(c){ return c.title.toLowerCase(); });
      if (cats.some(function(c){ return CAT_BAD_CATS.some(function(b){ return c.indexOf(b) !== -1; }); })) return;
      var meta = ii.extmetadata||{};
      // Date filter: only use DateTimeOriginal (artwork creation date), not DateTime (scan date)
      var dateOrig = (meta.DateTimeOriginal&&meta.DateTimeOriginal.value)||'';
      var yr = dateOrig.match(/(19[6-9][0-9]|20[0-9][0-9])/);
      var wikiCatDateCutoff = _bulkDesperateRelax ? 1995 : 1960;
      if (yr && parseInt(yr[1]) > wikiCatDateCutoff) return;
      // Reliable thumbnail: prefer Wikimedia-generated thumb, fall back to Special:FilePath resize
      var fname_enc = encodeURIComponent((p.title||'').replace('File:','').replace(/ /g,'_'));
      var thumbUrl = (ii.thumburl && ii.thumburl !== ii.url)
        ? ii.thumburl
        : 'https://commons.wikimedia.org/wiki/Special:FilePath/'+fname_enc+'?width=600';
      var artist = cleanWikiMeta((meta.Artist&&meta.Artist.value)||'Unknown').slice(0,100);
      var desc = cleanWikiMeta((meta.ImageDescription&&meta.ImageDescription.value)||'').slice(0,200);
      results.push({
        title: (p.title||'').replace('File:','').replace(/\.[^.]+$/,'').replace(/_/g,' '),
        artist: artist,
        date: dateOrig.slice(0,50),
        source: 'Wikimedia Commons',
        description: desc,
        downloadUrl: wikimediaImageProxyUrl(ii.url),
        thumbnailUrl: wikimediaImageProxyUrl(thumbUrl),
        sourceUrl: 'https://commons.wikimedia.org/wiki/'+encodeURIComponent(p.title||'')
      });
    });
    return results.slice(0, n);
  } catch(e){console.warn("fetchWikimediaCategory error:",e.message||e);return [];}
}

async function fetchDPLA(term, n) {
  // DPLA API key expired. Use Europeana (Swedish/Nordic heritage collections)
  // as an alternative European aggregator that complements the German/Dutch sources.
  try {
    // Rotate through Nordic countries to maximise variety across searches
    var countries = ['sweden','norway','denmark','finland','estonia','latvia'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      // Fallback: broad Europeana with start offset for variety
      var start = Math.floor(Math.random() * 8) * n + 1;
      var d2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(term)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start, HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!d2.items||!d2.items.length) return [];
      d = d2;
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (Nordic Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchDPLA error:",e.message||e);return [];}
}

async function fetchNGA(term, n) {
  // NGA JSON API is no longer available (404 as of 2025).
  // Use Europeana with Italian/Spanish heritage, which complements the Northern European sources.
  try {
    // Rotate through Southern European countries
    var countries = ['italy','spain','portugal','greece','czech_republic','hungary','austria'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      // Fallback: Europeana with different start offset
      var start = Math.floor(Math.random() * 12) * n + 1;
      var d2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(term)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start, HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!d2.items||!d2.items.length) return [];
      d = d2;
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (European Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchNGA error:",e.message||e);return [];}
}
async function fetchEuropeana(term, n) {
  try {
    // Wider page offset so repeat queries do not hit the same ranked slice.
    var pageRows = Math.min(100, Math.max(n * 10, 40));
    var euStart = Math.floor(Math.random() * 45) * Math.max(1, n) + 1;
    var d = await fetchWithTimeout(
      'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
        + encodeURIComponent(term) + '&qf=TYPE:IMAGE&rows=' + pageRows + '&start=' + euStart,
      HTTP_MS
    ).then(function(r){ return r.json(); });
    if (!d.items || !d.items.length) {
      d = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
          + encodeURIComponent(term) + '&qf=TYPE:IMAGE&rows=' + pageRows,
        HTTP_MS
      ).then(function(r){ return r.json(); });
    }
    if (!d.items || !d.items.length) return [];
    var items = d.items.filter(function(i){
      return i.edmIsShownBy && i.edmIsShownBy[0] && isUsableEuropeanaImageUrl(i.edmIsShownBy[0]);
    });
    shuffle(items);
    var results = [];
    // Scan shuffled items until we have n usable rows (year filter drops many); do not slice before filtering.
    for (var i = 0; i < items.length && results.length < n; i++) {
      var item = items[i];
      var yr = String((item.year && item.year[0]) || '').match(/(19[3-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) continue;
      results.push({
        title: (item.title && item.title[0]) || 'Untitled',
        artist: (item.dcCreator && item.dcCreator[0]) || 'Unknown',
        date: (item.year && item.year[0]) || '',
        source: 'Europeana',
        description: '',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid || ''
      });
    }
    return results;
  } catch (e) { console.warn("fetch error:", e.message || e); return []; }
}


async function fetchWalters(term, n) {
  // Walters Art Museum API was retired (404). Replaced with Victoria & Albert Museum
  // — 1.8M objects, strong decorative arts, manuscripts, prints. Free JSON API, no key.
  try {
    // V&A rejects page_size > 100 (422). Bulk search passes large `n` → n*3 must be capped.
    var pageSize = Math.min(100, Math.max(12, n * 3));
    // Use a random page offset so repeated searches don't always return the same
    // top-ranked item (e.g. the same Masonic chair for every Freemasonry search).
    var randPage = Math.floor(Math.random() * 4) + 1;
    var d = await fetchWithTimeout(
      'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(term)
      +'&images_exist=1&page_size='+pageSize+'&page='+randPage, HTTP_MS
    ).then(function(r){ return r.json(); });
    // Fall back to page 1 if the random page returned no results
    if (!d.records||!d.records.length) {
      d = await fetchWithTimeout(
        'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(term)
        +'&images_exist=1&page_size='+pageSize, HTTP_MS
      ).then(function(r){ return r.json(); });
    }
    if (!d.records||!d.records.length) return [];
    var items = d.records.filter(function(o){ return o._primaryImageId; });
    shuffle(items);
    return items.slice(0,n).map(function(o){
      var imgId = o._primaryImageId||'';
      var thumb = 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/!1200,1200/0/default.jpg';
      var full  = 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/max/0/default.jpg';
      var maker = (o._primaryMaker&&o._primaryMaker.name) || 'Unknown';
      return {
        title: o._primaryTitle||'Untitled',
        artist: maker,
        date: o._primaryDate||'',
        source: 'Victoria & Albert Museum',
        description: o.objectType||'',
        downloadUrl: full,
        thumbnailUrl: thumb,
        sourceUrl: 'https://collections.vam.ac.uk/item/'+o.systemNumber
      };
    });
  } catch(e){console.warn("fetchWalters error:",e.message||e);return [];}
}

async function fetchBHL(term, n) {
  // BHL API requires registration. Use Open Library instead — 20M+ books,
  // cover images freely available, no key required.
  // Bias toward illustration keywords (still covers, but fewer random spines).
  try {
    var bhlPage = Math.floor(Math.random()*6)+1;
    var url = 'https://openlibrary.org/search.json?q='+encodeURIComponent(term)
      +'+illustrated+illustration&has_fulltext=true&limit='+(n*4)+'&page='+bhlPage
      +'&fields=key,title,author_name,first_publish_year,cover_i';
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.docs||!d.docs.length) {
      url = 'https://openlibrary.org/search.json?q='+encodeURIComponent(term)
        +'+illustrated&has_fulltext=true&limit='+(n*4)+'&page='+bhlPage
        +'&fields=key,title,author_name,first_publish_year,cover_i';
      d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    }
    if (!d.docs||!d.docs.length) return [];
    var items = d.docs.filter(function(o){
      return o.cover_i;
    });
    shuffle(items);
    var olCap = Math.max(1, Math.round(n * 0.45));
    return items.slice(0, olCap).map(function(o){
      var coverId = o.cover_i;
      var thumb = 'https://covers.openlibrary.org/b/id/'+coverId+'-M.jpg';
      var full  = 'https://covers.openlibrary.org/b/id/'+coverId+'-L.jpg';
      var yr = String(o.first_publish_year||'');
      // Skip modern books
      if (yr && parseInt(yr) > 1930) return null;
      return {
        title: o.title||'Untitled',
        artist: (o.author_name&&o.author_name[0])||'Unknown',
        date: yr,
        source: 'Open Library',
        description: 'Historical book cover (Open Library)',
        downloadUrl: full,
        thumbnailUrl: thumb,
        sourceUrl: 'https://openlibrary.org'+o.key
      };
    }).filter(Boolean);
  } catch(e){console.warn("fetchBHL error:",e.message||e);return [];}
}

async function fetchFlickrCommons(term, n) {
  // Flickr Commons - 100+ cultural institutions, no known copyright
  try {
    var fPage = Math.floor(Math.random()*8)+1; // pages 1-8
    var d = await fetchWithTimeout('https://api.flickr.com/services/rest/?method=flickr.photos.search&api_key=3e7cc266ae2b0e0d78e279ce8e361736&text='+encodeURIComponent(term)+'&license=7,8&is_commons=1&content_type=1&media=photos&per_page='+(n*3)+'&page='+fPage+'&format=json&nojsoncallback=1&extras=url_o,url_b,url_c,url_z,owner_name,date_taken,description', HTTP_MS).then(function(r){return r.json();});
    if (!d.photos||!d.photos.photo||!d.photos.photo.length) // retry page 1
      d = await fetchWithTimeout('https://api.flickr.com/services/rest/?method=flickr.photos.search&api_key=3e7cc266ae2b0e0d78e279ce8e361736&text='+encodeURIComponent(term)+'&license=7,8&is_commons=1&content_type=1&media=photos&per_page='+(n*3)+'&format=json&nojsoncallback=1&extras=url_o,url_b,url_c,url_z,owner_name,date_taken,description', HTTP_MS).then(function(r){return r.json();});
    if (!d.photos||!d.photos.photo||!d.photos.photo.length) return [];
    var BAD_FLICKR = ['portrait of','photograph of','photo of','picture of','modern','contemporary','1940','1950','1960','1970','1980','1990','2000','2001','2002','2003','2004','2005','2006','2007','2008','2009','2010'];
    var items = d.photos.photo.filter(function(p){
      if (!(p.url_b||p.url_o||p.url_c)) return false;
      var titleLower = (p.title||'').toLowerCase();
      if (BAD_FLICKR.some(function(b){ return titleLower.indexOf(b)!==-1; })) return false;
      // Reject photos taken after 1930
      if (p.datetaken) {
        var yr = parseInt(String(p.datetaken).slice(0,4));
        if (yr > 1930) return false;
      }
      return true;
    }); shuffle(items);
    return items.slice(0,n).map(function(p){
      var full = p.url_o||p.url_b||p.url_c||p.url_z||'';
      var thumb = p.url_z||p.url_c||full;
      return {title:p.title||'Untitled',artist:p.ownername||'Unknown',date:p.datetaken?p.datetaken.slice(0,4):'',source:'Flickr Commons',description:(p.description&&p.description._content||'').slice(0,200),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://www.flickr.com/photos/'+p.owner+'/'+p.id};
    });
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchSmithsonian(term, n) {
  // Smithsonian Institution - 21 museums including Freer Gallery (Asian art).
  // DEMO_KEY is permanently rate-limited; using Wellcome Collection API as a rich
  // medical/science/art alternative with strong overlap with Smithsonian subject matter.
  try {
    var siStart = Math.floor(Math.random()*8)*n; // random start offset
    var siUrl = function(start) {
      return 'https://api.si.edu/openaccess/api/v1.0/search?q='+encodeURIComponent(term)
        +'&rows='+(n*4)+'&start='+start+'&online_media_type=Images&api_key=DEMO_KEY';
    };
    async function siGet(start) {
      var r = await siRateLimit(function() {
        return fetchWithTimeout(siUrl(start), HTTP_MS, JSON_ACCEPT);
      });
      if (r.status === 429) {
        await new Promise(function(res) { setTimeout(res, 2800); });
        r = await siRateLimit(function() {
          return fetchWithTimeout(siUrl(start), HTTP_MS, JSON_ACCEPT);
        });
      }
      if (!r.ok) return null;
      return r.json();
    }
    var d = await siGet(siStart);
    if (!d || !d.response || !d.response.rows || !d.response.rows.length) {
      d = await siGet(0);
    }
    if (d && d.response && d.response.rows && d.response.rows.length) {
      var items = d.response.rows; shuffle(items);
      var results = [];
      items.forEach(function(row){
        if (results.length>=n) return;
        try {
          var objType = (row.content&&row.content.indexedStructured&&row.content.indexedStructured.object_type||[]).join(' ').toLowerCase();
          if (objType && (objType.indexOf('book')!==-1||objType.indexOf('photograph')!==-1||objType.indexOf('document')!==-1||objType.indexOf('publication')!==-1)) return;
          var media = row.content&&row.content.descriptiveNonRepeating&&row.content.descriptiveNonRepeating.online_media;
          if (!media||!media.media||!media.media.length) return;
          var imgs = media.media.filter(function(m){return m.content&&/\.(jpg|jpeg|png)/i.test(m.content);});
          if (!imgs.length) imgs = media.media.filter(function(m){return m.content&&m.content.indexOf('http')===0;});
          if (!imgs.length) return;
          var full = imgs[0].content;
          var thumb = (imgs[0].thumbnail&&imgs[0].thumbnail.url)||imgs[0].thumbnail||full;
          var desc = row.content&&row.content.freetext&&row.content.freetext.notes&&row.content.freetext.notes[0]&&row.content.freetext.notes[0].content||'';
          results.push({title:row.title||'Untitled',artist:'Unknown',date:'',source:'Smithsonian',description:desc.slice(0,200),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://www.si.edu/object/'+row.id});
        } catch(e){}
      });
      if (results.length) return results;
    }
    // Fallback: Europeana Belgium/Netherlands when DEMO_KEY is rate-limited
    var fallbackCountries = ['belgium','netherlands','luxembourg'];
    var fc = fallbackCountries[Math.floor(Math.random()*fallbackCountries.length)];
    var eu = await fetchWithTimeout(
      'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+fc+'&rows='+(n*3), HTTP_MS
    ).then(function(r){ return r.json(); });
    if (!eu.items||!eu.items.length) {
      // Last fallback: broad Europeana with a random offset
      var start2 = Math.floor(Math.random()*15)*n+1;
      var eu2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(term)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start2, HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!eu2.items||!eu2.items.length) return [];
      eu = eu2;
    }
    var eitems = eu.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(eitems);
    return eitems.slice(0,n).map(function(item){
      return {
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (Benelux Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      };
    });
  } catch(e){console.warn("fetchSmithsonian error:",e.message||e);return [];}
}

async function fetchMIA(term, n) {
  // Minneapolis Institute of Art - strong Asian, African, Islamic collections
  // Note: the `filters=` query param causes 500 on their API; filter client-side instead
  try {
    var mFrom = Math.floor(Math.random()*8)*n; // random offset: 0, n, 2n … 7n
    var d = await fetchWithTimeout(
      'https://search.artsmia.org/'+encodeURIComponent(term)+'?size='+(n*4)+'&from='+mFrom,
      HTTP_MS).then(function(r){ return r.json(); });
    if (!d.hits||!d.hits.hits||!d.hits.hits.length)
      d = await fetchWithTimeout('https://search.artsmia.org/'+encodeURIComponent(term)+'?size='+(n*4), HTTP_MS).then(function(r){ return r.json(); });
    if (!d.hits||!d.hits.hits||!d.hits.hits.length) return [];
    var items = d.hits.hits.filter(function(h){
      var s = h._source||{};
      // Must have image:valid, no copyright, AND the CDN fields needed to build image URLs
      return s.image === 'valid' && !s.image_copyright &&
             s.Cache_Location && s.Primary_RenditionNumber;
    });
    shuffle(items);
    return items.slice(0,n).map(function(h){
      var src = h._source||{};
      // Build URL using the new img.artsmia.org CDN (discovered from image-cdn.js in artsmia/art repo)
      // Pattern: https://img.artsmia.org/web_objects_cache/{Cache_Location}/{fileBase}_{size}.jpg
      var cachePath = (src.Cache_Location||'').replace(/\\/g, '/');
      var fileBase  = (src.Primary_RenditionNumber||'').replace(/\.jpg$/i, '');
      var cdnBase   = 'https://img.artsmia.org/web_objects_cache/';
      var fullUrl   = cdnBase + cachePath + '/' + fileBase + '_800.jpg';
      var thumbUrl  = cdnBase + cachePath + '/' + fileBase + '_400.jpg';
      return {
        title: src.title||'Untitled',
        artist: src.artist||src.attribution||'Unknown',
        date: src.dated||'',
        source: 'Minneapolis Institute of Art',
        description: (src.medium||'')+(src.department?' · '+src.department:''),
        downloadUrl: fullUrl,
        thumbnailUrl: thumbUrl,
        sourceUrl: 'https://collections.artsmia.org/art/'+src.id
      };
    });
  } catch(e){console.warn("fetchMIA error:",e.message||e);return [];}
}

async function fetchSMK(term, n) {
  // SMK - National Gallery of Denmark - strong European masters, CC0
  try {
    var smkOffset = Math.floor(Math.random()*8)*n;
    var d = await fetchWithTimeout('https://api.smk.dk/api/v1/art/search/?keys='+encodeURIComponent(term)+'&has_image=true&public_domain=true&language=en&rows='+(n*3)+'&offset='+smkOffset, HTTP_MS).then(function(r){return r.json();});
    if (!d.items||!d.items.length)
      d = await fetchWithTimeout('https://api.smk.dk/api/v1/art/search/?keys='+encodeURIComponent(term)+'&has_image=true&public_domain=true&language=en&rows='+(n*3), HTTP_MS).then(function(r){return r.json();});
    if (!d.items||!d.items.length) return [];
    // Use items that have a direct image URL or iiif id
    var items = d.items.filter(function(o){
      return (o.image_iiif_id||o.iiif_id||o.image_thumbnail||o.image_native);
    }); shuffle(items);
    return items.slice(0,n).map(function(o){
      // SMK IIIF: correct path is /iiif/jp2/ID/full/!1024,1024/0/default.jpg
      var iiif = o.image_iiif_id||o.iiif_id||'';
      var full, thumb;
      if (o.image_native) {
        full  = o.image_native;
        thumb = o.image_thumbnail||o.image_native;
      } else if (iiif) {
        full  = 'https://iip.smk.dk/iiif/jp2/'+iiif+'/full/max/0/default.jpg';
        thumb = 'https://iip.smk.dk/iiif/jp2/'+iiif+'/full/!1200,1200/0/default.jpg';
      } else {
        full = thumb = '';
      }
      if (!full) return null;
      var artist = o.artist&&o.artist.length ? o.artist[0] : 'Unknown';
      return {title:o.titles&&o.titles[0]&&o.titles[0].title||'Untitled',artist:artist,date:o.production_date&&o.production_date[0]&&o.production_date[0].period||'',source:'SMK (National Gallery of Denmark)',description:(o.object_names&&o.object_names[0]&&o.object_names[0].name||'')+(o.techniques&&o.techniques.length?' · '+o.techniques[0]:''),downloadUrl:full,thumbnailUrl:thumb,sourceUrl:'https://open.smk.dk/artwork/image/'+o.object_number};
    }).filter(Boolean);
  } catch(e){console.warn("fetch error:",e.message||e);return [];}
}

async function fetchDigitalNZ(term, n) {
  // DigitalNZ API key invalid. Using Europeana Germany at a different page offset
  // to complement fetchBSB, plus a Europeana broad fallback.
  try {
    // Use a mid-range random offset to get different Deutsche Fotothek items than BSB/Harvard
    var start = Math.floor(Math.random() * 10) * n + (n * 3) + 1;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+start;
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      // Fallback: Europeana Rijksmuseum (Netherlands - different from COUNTRY:germany)
      var d2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(term)+'&qf=TYPE:IMAGE&qf=DATA_PROVIDER:"Rijksmuseum"&rows='+(n*3), HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!d2.items||!d2.items.length) return [];
      d = d2;
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'German Collections (BSB)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchDigitalNZ error:",e.message||e);return [];}
}

async function fetchScienceHistory(term, n) {
  // Science History Institute site is timing out. Replaced with V&A science/chemistry
  // objects — the Science Museum Group also included in V&A API scope.
  try {
    var vPage = Math.floor(Math.random()*5)+1;
    var d = await fetchWithTimeout(
      'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(term)
      +'&images_exist=1&page_size='+(n*3)+'&kw_object_type=book&page='+vPage,
      HTTP_MS).then(function(r){ return r.json(); });
    if (!(d.records&&d.records.length)) d = await fetchWithTimeout(
      'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(term)
      +'&images_exist=1&page_size='+(n*3)+'&kw_object_type=book',
      HTTP_MS).then(function(r){ return r.json(); });
    // Also try without kw_object_type for broader results
    var d2 = await fetchWithTimeout(
      'https://api.vam.ac.uk/v2/objects/search?q='+encodeURIComponent(term+' illustration')
      +'&images_exist=1&page_size='+(n*2)+'&page='+vPage, HTTP_MS
    ).then(function(r){ return r.json(); });
    var combined = (d.records||[]).concat(d2.records||[]);
    var items = combined.filter(function(o){ return o._primaryImageId; });
    // Dedupe by systemNumber
    var seen = {};
    items = items.filter(function(o){
      if (seen[o.systemNumber]) return false;
      seen[o.systemNumber] = true;
      return true;
    });
    shuffle(items);
    return items.slice(0,n).map(function(o){
      var imgId = o._primaryImageId||'';
      return {
        title: o._primaryTitle||'Untitled',
        artist: (o._primaryMaker&&o._primaryMaker.name)||'Unknown',
        date: o._primaryDate||'',
        source: 'Victoria & Albert Museum (Science)',
        description: o.objectType||'',
        downloadUrl: 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/max/0/default.jpg',
        thumbnailUrl: 'https://framemark.vam.ac.uk/collections/'+imgId+'/full/!1200,1200/0/default.jpg',
        sourceUrl: 'https://collections.vam.ac.uk/item/'+o.systemNumber
      };
    });
  } catch(e){console.warn("fetchScienceHistory error:",e.message||e);return [];}
}

async function fetchPolona(term, n) {
  // Polona - National Digital Library of Poland - manuscripts, prints, maps
  // polona.pl/api was retired; use polona2.pl/api which has the same content.
  try {
    var polonaFrom = Math.floor(Math.random()*8)*n;
    var d = await fetchWithTimeout(
      'https://polona2.pl/api/entities/?query='+encodeURIComponent(term)
      +'&size='+(n*3)+'&from='+polonaFrom,
      HTTP_MS).then(function(r){ return r.json(); });
    if (!(d.hits&&d.hits.length)) d = await fetchWithTimeout(
      'https://polona2.pl/api/entities/?query='+encodeURIComponent(term)+'&size='+(n*3),
      HTTP_MS).then(function(r){ return r.json(); });
    var hits = d.hits || [];
    if (!hits.length) return [];
    var items = hits.filter(function(h){
      return h.main_scan && h.main_scan.thumbnails && h.main_scan.thumbnails.length;
    });
    shuffle(items);
    return items.slice(0,n).map(function(h){
      var scan = h.main_scan;
      // Largest thumbnail: type=huge (800px)
      var thumbs = scan.thumbnails||[];
      var huge   = thumbs.filter(function(t){ return t.url&&t.url.indexOf('huge')!==-1; })[0];
      var large  = thumbs.filter(function(t){ return t.url&&t.url.indexOf('large')!==-1; })[0];
      var small  = thumbs[0];
      var thumb  = (huge||large||small||{}).url||'';
      // Full JPEG from resources
      var resources = scan.resources||[];
      var jpgRes = resources.filter(function(r){ return r.mime==='image/jpeg' && r.downloadable; })[0];
      var full   = jpgRes ? jpgRes.url : thumb;
      if (!thumb) return null;
      return {
        title: h.title||'Untitled',
        artist: (h.creator_name&&h.creator_name[0])||'Unknown',
        date: h.date_descriptive||String(h.date||''),
        source: 'Polona (National Library of Poland)',
        description: (Array.isArray(h.subject) ? h.subject.join(', ') : (h.subject||'')),
        downloadUrl: full||thumb,
        thumbnailUrl: thumb,
        sourceUrl: 'https://polona2.pl/preview/'+h.id
      };
    }).filter(Boolean);
  } catch(e){console.warn("fetchPolona error:",e.message||e);return [];}
}

async function fetchBSB(term, n) {
  // BSB search API was retired (404). Use Europeana filtered to German-speaking
  // institutions, which indexes Bayerische Staatsbibliothek, German museums, etc.
  // Post-filter: COUNTRY:germany still surfaces mis-tagged Nordic items — drop obvious non-German providers.
  var BSB_EXCLUDE_DATAPROVIDER = /\bDanish\b|\bDenmark\b|\bDanmarks\b|\bSwedish\b|\bSweden\b|\bNorwegian\b|\bNorway\b|\bFinnish\b|\bFinland\b|\bIceland(ic)?\b|\bNational Museum of Denmark\b|\bKulturstyrelsen\b|\bStatens Museum\b|\bsmk\.dk\b|\bkb\.dk\b|\bnatmus\.dk\b|\blouisiana\.dk\b/i;
  try {
    var bsbStart = Math.floor(Math.random()*8)*n;
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3)+'&start='+(bsbStart+1);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
        +'&reusability=open&media=true&query='+encodeURIComponent(term)
        +'&qf=TYPE:IMAGE&qf=COUNTRY:germany&rows='+(n*3);
      d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    }
    if (!d.items||!d.items.length) return [];
    var items = d.items.filter(function(i){
      if (!i.edmIsShownBy || !i.edmIsShownBy[0] || !isUsableEuropeanaImageUrl(i.edmIsShownBy[0])) return false;
      var dp = (i.dataProvider && i.dataProvider[0]) || '';
      if (BSB_EXCLUDE_DATAPROVIDER.test(dp)) return false;
      return true;
    });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'German Collections (BSB)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchBSB error:",e.message||e);return [];}
}


async function fetchFinna(term, n) {
  // Finna - Finnish archives, libraries and museums aggregator
  // 9M records, CORS open, no key required
  try {
    var finnaPage = Math.floor(Math.random()*6)+1; // pages 1-6
    var url = 'https://api.finna.fi/v1/search?lookfor='+encodeURIComponent(term)
      +'&type=AllFields&filter[]=~format:0/Image/'
      +'&limit='+(n*3)+'&page='+finnaPage+'&field[]=title&field[]=authors&field[]=year'
      +'&field[]=images&field[]=id&field[]=summary&field[]=onlineURLs';
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){return r.json();});
    if (!d.records||!d.records.length) {
      url = 'https://api.finna.fi/v1/search?lookfor='+encodeURIComponent(term)
        +'&type=AllFields&filter[]=~format:0/Image/'
        +'&limit='+(n*3)+'&field[]=title&field[]=authors&field[]=year'
        +'&field[]=images&field[]=id&field[]=summary&field[]=onlineURLs';
      d = await fetchWithTimeout(url, HTTP_MS).then(function(r){return r.json();});
    }
    if (!d.records||!d.records.length) return [];
    var items = d.records.filter(function(r){
      return (r.onlineURLs&&r.onlineURLs.length) || (r.images&&r.images.length);
    });
    shuffle(items);
    return items.slice(0,n).map(function(r){
      // Prefer onlineURLs (source institution full-res) over the cover thumbnail
      var hiResUrl = null;
      if (r.onlineURLs && r.onlineURLs.length) {
        var imgLink = r.onlineURLs.find(function(u){ return u.url && /\.(jpg|jpeg|png|tif)/i.test(u.url); });
        if (imgLink) hiResUrl = imgLink.url;
      }
      var imgPath = r.images && r.images[0] ? r.images[0] : '';
      var coverUrl = imgPath ? (imgPath.indexOf('http')===0 ? imgPath : 'https://api.finna.fi'+imgPath) : null;
      // Use hi-res URL if available; fall back to cover (skip if neither)
      var imgUrl = hiResUrl || coverUrl;
      if (!imgUrl) return null;
      var author = r.authors && r.authors.main ? Object.keys(r.authors.main)[0] : 'Unknown';
      return {
        title: (Array.isArray(r.title)?r.title[0]:r.title)||'Untitled',
        artist: author,
        date: r.year||'',
        source: 'Finna (Finnish Heritage)',
        description: (r.summary&&r.summary[0])||'',
        downloadUrl: imgUrl,
        thumbnailUrl: imgUrl,
        sourceUrl: 'https://www.finna.fi/Record/'+encodeURIComponent(r.id)
      };
    }).filter(Boolean);
  } catch(e){console.warn("fetchFinna error:",e.message||e);return [];}
}


async function fetchRISD(term, n) {
  // RISD Museum API is broken (PHP/Drupal server error as of 2026).
  // Replaced with Europeana Czech Republic / Hungary / Poland / Slovakia —
  // Central European heritage that complements the Western/Nordic sources.
  try {
    var countries = ['czech_republic','hungary','poland','slovakia','slovenia','croatia','romania'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      // Fallback: broad Europeana at a large random offset
      var start = Math.floor(Math.random()*20)*n+1;
      var d2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='+encodeURIComponent(term)+'&qf=TYPE:IMAGE&rows='+(n*3)+'&start='+start, HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!d2.items||!d2.items.length) return [];
      d = d2;
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana (Central European Heritage)',
        description: (item.dataProvider&&item.dataProvider[0])||'',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){console.warn("fetchRISD error:",e.message||e);return [];}
}


async function fetchOpenverse(term, n) {
  // Openverse API is behind Cloudflare bot protection (403). Replaced with
  // Europeana broad search — returns diverse European cultural heritage images.
  try {
    // Rotate across countries to get variety across searches
    var countries = ['netherlands','italy','spain','belgium','austria','sweden','denmark','portugal'];
    var country = countries[Math.floor(Math.random()*countries.length)];
    var url = 'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich'
      +'&reusability=open&media=true&query='+encodeURIComponent(term)
      +'&qf=TYPE:IMAGE&qf=COUNTRY:'+country+'&rows='+(n*3);
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.items||!d.items.length) {
      // Fallback: try United Kingdom
      var d2 = await fetchWithTimeout(
        'https://api.europeana.eu/record/v2/search.json?wskey=apidemo&profile=rich&reusability=open&media=true&query='
        +encodeURIComponent(term)+'&qf=TYPE:IMAGE&qf=COUNTRY:united_kingdom&rows='+(n*3), HTTP_MS
      ).then(function(r){ return r.json(); });
      if (!d2.items||!d2.items.length) return [];
      d = d2;
    }
    var items = d.items.filter(function(i){ return i.edmIsShownBy&&i.edmIsShownBy[0]&&isUsableEuropeanaImageUrl(i.edmIsShownBy[0]); });
    shuffle(items);
    var results = [];
    items.slice(0,n).forEach(function(item){
      var yr = String((item.year&&item.year[0])||'').match(/(19[5-9]\d|20\d\d)/);
      if (yr && !_bulkDesperateRelax) return;
      results.push({
        title: (item.title&&item.title[0])||'Untitled',
        artist: (item.dcCreator&&item.dcCreator[0])||'Unknown',
        date: (item.year&&item.year[0])||'',
        source: 'Europeana ('+(item.dataProvider&&item.dataProvider[0]||country)+')',
        description: '',
        downloadUrl: europeanaRowDownloadUrl(item),
        thumbnailUrl: europeanaRowThumb(item),
        sourceUrl: item.guid||''
      });
    });
    return results;
  } catch(e){ console.warn("fetchOpenverse error:", e.message||e); return []; }
}

/** Pick a real page-scan JPEG from IA /metadata/.../files (hardcoded page/n1_w1200.jpg often 404s). */
function pickInternetArchivePageImage(resultFiles) {
  if (!Array.isArray(resultFiles) || !resultFiles.length) return '';
  var pageW = [];
  var i, f, name, m;
  for (i = 0; i < resultFiles.length; i++) {
    f = resultFiles[i];
    name = f.name || '';
    m = /^page\/n(\d+)_w(\d+)\.jpg$/i.exec(name);
    if (m) pageW.push({ n: parseInt(m[1], 10), w: parseInt(m[2], 10), name: name });
  }
  if (pageW.length) {
    // Deprioritize n0–n2 (copyright/title/cover-like); prefer n4–n12 interior plates when available.
    function iaPageScore(num) {
      if (num === 0) return 1000;
      if (num === 1) return 500;
      if (num === 2) return 200;
      if (num >= 4 && num <= 12) return 0 + num * 0.01;
      if (num === 3) return 50;
      return 100 + num;
    }
    pageW.sort(function(a, b) {
      var d = iaPageScore(a.n) - iaPageScore(b.n);
      if (d !== 0) return d;
      return b.w - a.w;
    });
    return pageW[0].name;
  }
  var pageAny = resultFiles.filter(function(f) {
    var nm = (f.name || '').toLowerCase();
    return /^page\//.test(nm) && /\.(jpg|jpeg|png)$/i.test(nm) && nm.indexOf('thumb') === -1;
  });
  if (pageAny.length) {
    pageAny.sort(function(a, b) { return parseInt(b.size || 0, 10) - parseInt(a.size || 0, 10); });
    return pageAny[0].name;
  }
  return '';
}

/** Count distinct page-scan images (multi-page book signal for archive.org/embed viewer). */
function countInternetArchivePageLikeFiles(resultFiles) {
  if (!Array.isArray(resultFiles) || !resultFiles.length) return 0;
  var seen = {};
  var i, name, nm;
  for (i = 0; i < resultFiles.length; i++) {
    name = resultFiles[i].name || '';
    nm = name.toLowerCase();
    if (nm.indexOf('thumb') !== -1) continue;
    if (/^page\/.*\.(jpg|jpeg|png)$/i.test(name)) seen[name] = true;
  }
  return Object.keys(seen).length;
}

async function fetchInternetArchive(term, n) {
  // Internet Archive — historical illustrated books, prints, ephemera
  // Resolve real /page/*.jpg names via metadata (fixed path n1_w1200 is missing on many items).
  try {
    var iaDateMax = _bulkDesperateRelax ? 1970 : 1930;
    var q = '('+term+') AND mediatype:texts AND date:[* TO '+iaDateMax+']'
      +' AND -subject:(photograph) AND -subject:(photo)'
      +' AND -contributor:(Google) AND -contributor:(googlebooks)';
    var iaPage = Math.floor(Math.random()*6)+1; // pages 1-6
    var url = 'https://archive.org/advancedsearch.php?q='+encodeURIComponent(q)
      +'&fl[]=identifier,title,creator,date,description,contributor'
      +'&rows='+(n*6)+'&page='+iaPage+'&output=json';
    var d = await fetchWithTimeout(url, HTTP_MS).then(function(r){ return r.json(); });
    if (!d.response||!d.response.docs||!d.response.docs.length) return [];
    var items = d.response.docs.filter(function(o){
      if (!o.identifier) return false;
      if (/goog$/.test(o.identifier)) return false;
      var contrib = String(o.contributor||'').toLowerCase();
      if (contrib.indexOf('google') !== -1) return false;
      return true;
    });
    shuffle(items);
    var candidates = items.slice(0, Math.min(items.length, n * 6));
    var IA_META_MS = 8000;
    var metas = await Promise.all(candidates.map(function(o){
      return fetchWithTimeout('https://archive.org/metadata/'+encodeURIComponent(o.identifier)+'/files', IA_META_MS)
        .then(function(r){ return r.json(); }).catch(function(){ return null; });
    }));
    var results = [];
    var idSeen = {};
    var j, o, id, meta, rel, imgUrl;
    for (j = 0; j < candidates.length && results.length < n; j++) {
      o = candidates[j];
      id = o.identifier;
      if (!id || idSeen[id]) continue;
      meta = metas[j];
      rel = (meta && Array.isArray(meta.result)) ? pickInternetArchivePageImage(meta.result) : '';
      if (!rel) continue;
      idSeen[id] = true;
      imgUrl = 'https://archive.org/download/'+id+'/'+rel.split('/').map(encodeURIComponent).join('/');
      var pageCount = (meta && Array.isArray(meta.result)) ? countInternetArchivePageLikeFiles(meta.result) : 0;
      var row = {
        title: (Array.isArray(o.title) ? o.title[0] : o.title)||'Untitled',
        artist: (Array.isArray(o.creator) ? o.creator[0] : o.creator)||'Unknown',
        date: (Array.isArray(o.date) ? o.date[0] : o.date)||'',
        source: 'Internet Archive',
        description: (Array.isArray(o.description) ? o.description[0] : o.description||'').slice(0,200),
        downloadUrl: imgUrl,
        thumbnailUrl: imgUrl,
        sourceUrl: 'https://archive.org/details/'+id
      };
      if (pageCount >= 2) {
        row.embedUrl = 'https://archive.org/embed/' + encodeURIComponent(id);
      }
      results.push(row);
    }
    return results;
  } catch(e){ console.warn("fetchInternetArchive error:", e.message||e); return []; }
}

// ── MAIN SEARCH ──────────────────────────────────────────

module.exports = { shuffle, cleanWikiMeta, fetchWithTimeout, proxyImageUrl, cleanUrl, imageUrlFingerprint, setBulkDesperateRelax, setApiDebugSink, clearApiDebugSink, fetchMet, fetchChicago, fetchCleveland, fetchHarvard, fetchWellcome, fetchRijks, fetchWikimedia, fetchWikimediaCategory, fetchDPLA, fetchNGA, fetchEuropeana, fetchWalters, fetchBHL, fetchFlickrCommons, fetchSmithsonian, fetchMIA, fetchSMK, fetchDigitalNZ, fetchScienceHistory, fetchPolona, fetchBSB, fetchFinna, fetchRISD, fetchOpenverse, fetchInternetArchive };
