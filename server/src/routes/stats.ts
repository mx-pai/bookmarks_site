import type { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { getDb } from '../db';

export const statsRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const db = getDb();

  app.get('/stats', async () => {
    const total = (db.prepare('SELECT COUNT(1) AS c FROM bookmarks WHERE deleted_at IS NULL').get() as { c: number }).c;
    const byTag = db.prepare(`
      SELECT t.id, t.name, t.slug, COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bt.bookmark_id END) AS count
      FROM tags t
      LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
      LEFT JOIN bookmarks b ON b.id = bt.bookmark_id
      GROUP BY t.id
      HAVING count > 0
      ORDER BY count DESC, t.name COLLATE NOCASE ASC
      LIMIT 20
    `).all() as Array<{ id: number; name: string; slug: string; count: number }>;

    const byCollection = db.prepare(`
      SELECT c.id, c.name, c.icon, COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bc.bookmark_id END) AS count
      FROM collections c
      LEFT JOIN bookmark_collections bc ON bc.collection_id = c.id
      LEFT JOIN bookmarks b ON b.id = bc.bookmark_id
      GROUP BY c.id
      HAVING count > 0
      ORDER BY count DESC, c.name COLLATE NOCASE ASC
      LIMIT 20
    `).all() as Array<{ id: number; name: string; icon: string | null; count: number }>;

    const byStatus = db.prepare(`
      SELECT COALESCE(status, '(none)') AS key, COUNT(1) AS count
      FROM bookmarks
      WHERE deleted_at IS NULL
      GROUP BY COALESCE(status, '(none)')
      ORDER BY count DESC, key ASC
    `).all() as Array<{ key: string; count: number }>;

    const recent = db.prepare(`
      SELECT id, title, url, domain, status, updated_at, created_at, deleted_at, is_favorite
      FROM bookmarks
      WHERE deleted_at IS NULL
      ORDER BY updated_at DESC, id DESC
      LIMIT 12
    `).all();

    return {
      total,
      byTag,
      byCollection,
      byStatus,
      recent,
    };
  });
};
