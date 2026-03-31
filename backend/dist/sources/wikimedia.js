"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.wikimediaSearch = wikimediaSearch;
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
async function wikimediaSearch(term, n) {
    // Basic Wikimedia Commons file search for bitmap images
    const q = `${term} filetype:bitmap`;
    const apiUrl = 'https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=' +
        encodeURIComponent(q) +
        '&srnamespace=6&srlimit=' +
        n * 4 +
        '&format=json&origin=*';
    const data = await fetchJson(apiUrl);
    if (!data || !data.query || !Array.isArray(data.query.search) || !data.query.search.length) {
        return [];
    }
    const titles = data.query.search.map((r) => r.title).slice(0, n * 2);
    if (!titles.length)
        return [];
    const imageInfoUrl = 'https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url|extmetadata&titles=' +
        encodeURIComponent(titles.join('|')) +
        '&format=json&origin=*';
    const infoData = await fetchJson(imageInfoUrl);
    if (!infoData || !infoData.query || !infoData.query.pages)
        return [];
    const items = [];
    for (const key of Object.keys(infoData.query.pages)) {
        const page = infoData.query.pages[key];
        if (!page.imageinfo || !page.imageinfo.length)
            continue;
        const ii = page.imageinfo[0];
        const full = ii.url;
        if (!full)
            continue;
        const meta = ii.extmetadata || {};
        const artist = (meta.Artist && meta.Artist.value) ||
            (meta.Credit && meta.Credit.value) ||
            'Unknown';
        const desc = (meta.ImageDescription && meta.ImageDescription.value) ||
            (meta.Credit && meta.Credit.value) ||
            '';
        items.push({
            title: page.title || 'Untitled',
            artist: stripHtml(artist),
            date: '',
            medium: '',
            source: 'Wikimedia Commons',
            description: stripHtml(desc).slice(0, 200),
            downloadUrl: full,
            thumbnailUrl: full,
            sourceUrl: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.title),
        });
        if (items.length >= n)
            break;
    }
    return items;
}
function stripHtml(input) {
    return input.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}
//# sourceMappingURL=wikimedia.js.map