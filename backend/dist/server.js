"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fastify_1 = __importDefault(require("fastify"));
const types_1 = require("./types");
const met_1 = require("./sources/met");
const wikimedia_1 = require("./sources/wikimedia");
const fastify = (0, fastify_1.default)({
    logger: true,
});
const PORT = Number(process.env.PORT || 4000);
fastify.get('/health', async () => {
    return { ok: true };
});
fastify.get('/api/met', async (req) => {
    const term = req.query.term || '';
    const n = Number(req.query.limit || 12);
    const items = await (0, met_1.metSearch)(term, n);
    return { items };
});
fastify.get('/api/wikimedia', async (req) => {
    const term = req.query.term || '';
    const n = Number(req.query.limit || 12);
    const items = await (0, wikimedia_1.wikimediaSearch)(term, n);
    return { items };
});
fastify.get('/api/search', async (req) => {
    const term = req.query.term || '';
    const n = Number(req.query.limit || 24);
    const sourcesParam = req.query.sources || 'met,wikimedia';
    const sources = sourcesParam.split(',').map((s) => s.trim()).filter(Boolean);
    const perSource = Math.max(Math.ceil(n / Math.max(sources.length, 1)), 4);
    const tasks = [];
    for (const src of sources) {
        if (src === 'met')
            tasks.push((0, met_1.metSearch)(term, perSource));
        else if (src === 'wikimedia')
            tasks.push((0, wikimedia_1.wikimediaSearch)(term, perSource));
    }
    const results = await Promise.all(tasks);
    const merged = [];
    const seen = new Set();
    for (const arr of results) {
        for (const item of arr) {
            const key = (item.downloadUrl || '').split('?')[0].toLowerCase();
            if (!key || seen.has(key))
                continue;
            seen.add(key);
            merged.push(item);
            if (merged.length >= n)
                break;
        }
        if (merged.length >= n)
            break;
    }
    return { items: merged };
});
fastify
    .listen({ port: PORT, host: '0.0.0.0' })
    .then(() => {
    fastify.log.info(`Backend running on http://localhost:${PORT}`);
})
    .catch((err) => {
    fastify.log.error(err, 'Failed to start backend');
    process.exit(1);
});
//# sourceMappingURL=server.js.map