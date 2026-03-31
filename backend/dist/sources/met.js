"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.metSearch = metSearch;
const undici_1 = require("undici");
const types_1 = require("../types");
async function fetchJson(url) {
    try {
        const { body } = await (0, undici_1.request)(url, {
            method: 'GET',
            headers: {
                'User-Agent': 'Iconothica-Aggregator/1.0',
                Accept: 'application/json, */*;q=0.8',
            },
        });
        const text = await body.text();
        try {
            return JSON.parse(text);
        }
        catch {
            return null;
        }
    }
    catch {
        return null;
    }
}
async function metSearch(term, n) {
    const searchUrl = 'https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&isPublicDomain=true&q=' +
        encodeURIComponent(term);
    const searchData = await fetchJson(searchUrl);
    if (!searchData || !Array.isArray(searchData.objectIDs) || !searchData.objectIDs.length) {
        return [];
    }
    const ids = searchData.objectIDs.slice(0, n * 4);
    const detailPromises = ids.map((id) => fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`));
    const details = (await Promise.all(detailPromises)).filter(Boolean);
    const items = [];
    for (const o of details) {
        if (items.length >= n)
            break;
        const full = o.primaryImage || o.primaryImageSmall;
        const thumb = o.primaryImageSmall || o.primaryImage;
        if (!full)
            continue;
        items.push({
            title: o.title || 'Untitled',
            artist: o.artistDisplayName || 'Unknown',
            date: o.objectDate || '',
            medium: o.medium || '',
            source: 'Metropolitan Museum',
            description: o.creditLine || '',
            downloadUrl: full,
            thumbnailUrl: thumb,
            sourceUrl: o.objectURL || '',
        });
    }
    return items;
}
//# sourceMappingURL=met.js.map