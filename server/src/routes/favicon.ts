import type { FastifyInstance, FastifyPluginAsync } from 'fastify';

import type { BookmarkRow } from '../db';
import { getDb } from '../db';
import { BookmarkIdParamsSchema } from '../schema';
import {
  fetchBestFaviconBinary,
  isRecentFaviconFailure,
  readFaviconFile,
  refreshBookmarkFavicon,
  refreshBookmarkFaviconDetailed,
} from '../utils/favicon';

const CACHE_CONTROL = 'public, max-age=3600';

function isForceRefresh(value: unknown): boolean {
  return value === '1' || value === 1 || value === true || value === 'true';
}

export { refreshBookmarkFavicon, refreshBookmarkFaviconDetailed };

export const faviconRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const db = getDb();

  app.get('/favicon/:id', async (req, reply) => {
    const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
    const query = ((req as { query?: { force?: unknown } }).query ?? {}) as { force?: unknown };
    const force = isForceRefresh(query.force);
    const row = db
      .prepare('SELECT id, url, favicon_path, favicon_failed_at FROM bookmarks WHERE id = ?')
      .get(params.id) as Pick<BookmarkRow, 'id' | 'url' | 'favicon_path'> & { favicon_failed_at: string | null } | undefined;

    if (!row) return reply.code(404).send({ error: 'Not Found' });

    const cached = row.favicon_path ? readFaviconFile(row.favicon_path) : null;
    if (cached) {
      return reply.header('Cache-Control', CACHE_CONTROL).type(cached.mimeType).send(cached.buffer);
    }

    if (!force && isRecentFaviconFailure(row.favicon_failed_at)) {
      return reply.code(404).header('X-Favicon-Status', 'failed').send();
    }

    try {
      const result = await refreshBookmarkFaviconDetailed({ id: row.id, url: row.url }, { force });
      if (result.status === 'success') {
        const saved = readFaviconFile(result.relativePath);
        if (saved) {
          return reply.header('Cache-Control', CACHE_CONTROL).type(saved.mimeType).send(saved.buffer);
        }
      }

      return reply.code(404).header('X-Favicon-Status', 'failed').send();
    } catch (error) {
      app.log.warn({ err: error, bookmarkId: row.id }, 'failed to refresh favicon');
      return reply.code(404).header('X-Favicon-Status', 'failed').send();
    }
  });

  app.get('/favicon', async (req, reply) => {
    const query = ((req as { query?: { force?: unknown; url?: string } }).query ?? {}) as {
      force?: unknown;
      url?: string;
    };
    const url = query.url ?? '';
    if (!url) {
      return reply.code(404).header('X-Favicon-Status', 'failed').send();
    }

    try {
      const result = await fetchBestFaviconBinary(url);
      if (!result) {
        return reply.code(404).header('X-Favicon-Status', 'failed').send();
      }

      return reply.header('Cache-Control', CACHE_CONTROL).type(result.mimeType ?? 'image/png').send(result.buffer);
    } catch (error) {
      app.log.warn({ err: error, force: isForceRefresh(query.force), url }, 'failed to proxy favicon');
      return reply.code(404).header('X-Favicon-Status', 'failed').send();
    }
  });
};
