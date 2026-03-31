import Fastify from 'fastify';
import { Artwork } from './types';
import { metSearch } from './sources/met';
import { wikimediaSearch } from './sources/wikimedia';

const fastify = Fastify({
  logger: true,
});

const PORT = Number(process.env.PORT || 4000);

fastify.get('/health', async () => {
  return { ok: true };
});

fastify.get('/api/met', async (req) => {
  const term = (req.query as any).term || '';
  const n = Number((req.query as any).limit || 12);
  const items = await metSearch(term, n);
  return { items };
});

fastify.get('/api/wikimedia', async (req) => {
  const term = (req.query as any).term || '';
  const n = Number((req.query as any).limit || 12);
  const items = await wikimediaSearch(term, n);
  return { items };
});

fastify.get('/api/search', async (req) => {
  const term = (req.query as any).term || '';
  const n = Number((req.query as any).limit || 24);
  const sourcesParam = ((req.query as any).sources as string | undefined) || 'met,wikimedia';
  const sources = sourcesParam.split(',').map((s) => s.trim()).filter(Boolean);

  const perSource = Math.max(Math.ceil(n / Math.max(sources.length, 1)), 4);

  const tasks: Promise<Artwork[]>[] = [];
  for (const src of sources) {
    if (src === 'met') tasks.push(metSearch(term, perSource));
    else if (src === 'wikimedia') tasks.push(wikimediaSearch(term, perSource));
  }

  const results = await Promise.all(tasks);
  const merged: Artwork[] = [];
  const seen = new Set<string>();

  for (const arr of results) {
    for (const item of arr) {
      const key = (item.downloadUrl || '').split('?')[0].toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
      if (merged.length >= n) break;
    }
    if (merged.length >= n) break;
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


