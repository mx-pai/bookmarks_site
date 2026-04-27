import path from 'node:path';

import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

import { initDbAndSeedIfNeeded } from './db';
import { bookmarksRoutes } from './routes/bookmarks';
import { collectionsRoutes } from './routes/collections';
import { faviconRoutes } from './routes/favicon';
import { statsRoutes } from './routes/stats';
import { tagsRoutes } from './routes/tags';

async function main() {
  initDbAndSeedIfNeeded();

  const app = Fastify({ logger: true });

  await app.register(cors, { origin: true });
  await app.register(bookmarksRoutes, { prefix: '/api' });
  await app.register(tagsRoutes, { prefix: '/api' });
  await app.register(collectionsRoutes, { prefix: '/api' });
  await app.register(statsRoutes, { prefix: '/api' });
  await app.register(faviconRoutes, { prefix: '/api' });

  app.get('/api/health', async () => ({ ok: true, time: new Date().toISOString() }));

  const webDistDir = path.resolve(__dirname, '../../web/dist');
  await app.register(fastifyStatic, {
    root: webDistDir,
    prefix: '/',
    decorateReply: false,
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.method !== 'GET') return reply.code(404).send({ error: 'Not Found' });
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not Found' });

    reply.type('text/html; charset=utf-8').sendFile('index.html', webDistDir);
  });

  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  await app.listen({ port, host });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
