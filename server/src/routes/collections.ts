import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { getDb } from '../db';
import {
  CollectionIdParamsSchema,
  CreateCollectionBodySchema,
  PatchCollectionBodySchema,
} from '../schema';
import { zodBadRequest } from './_util';

type CollectionRecord = {
  id: number;
  name: string;
  description: string | null;
  icon: string | null;
  is_smart: number;
  smart_query: string | null;
  sort_order: number | null;
  created_at: string;
  bookmark_count: number;
};

function getCollectionRow(id: number) {
  const db = getDb();
  return db
    .prepare(
      `SELECT
         c.*,
         COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bc.bookmark_id END) AS bookmark_count
       FROM collections c
       LEFT JOIN bookmark_collections bc ON bc.collection_id = c.id
       LEFT JOIN bookmarks b ON b.id = bc.bookmark_id
       WHERE c.id = ?
       GROUP BY c.id`,
    )
    .get(id) as CollectionRecord | undefined;
}

export const collectionsRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const db = getDb();

  app.get('/collections', async () => {
    const items = db.prepare(`
      SELECT
        c.*,
        COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bc.bookmark_id END) AS bookmark_count
      FROM collections c
      LEFT JOIN bookmark_collections bc ON bc.collection_id = c.id
      LEFT JOIN bookmarks b ON b.id = bc.bookmark_id
      GROUP BY c.id
      ORDER BY COALESCE(c.sort_order, 999999) ASC, bookmark_count DESC, c.name COLLATE NOCASE ASC
    `).all() as CollectionRecord[];

    return { items };
  });

  app.post('/collections', async (req, reply) => {
    try {
      const body = CreateCollectionBodySchema.parse((req as { body?: unknown }).body ?? {});
      const result = db
        .prepare(
          `INSERT INTO collections (name, description, icon, is_smart, smart_query, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          body.name.trim(),
          body.description?.trim() || null,
          body.icon?.trim() || null,
          body.is_smart ?? 0,
          body.smart_query?.trim() || null,
          body.sort_order ?? null,
        );

      reply.code(201).send(getCollectionRow(Number(result.lastInsertRowid)));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.patch('/collections/:id', async (req, reply) => {
    try {
      const params = CollectionIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const body = PatchCollectionBodySchema.parse((req as { body?: unknown }).body ?? {});
      const current = db.prepare('SELECT * FROM collections WHERE id = ?').get(params.id) as CollectionRecord | undefined;
      if (!current) return reply.code(404).send({ error: 'Not Found' });

      db.prepare(
        `UPDATE collections
         SET name = ?, description = ?, icon = ?, is_smart = ?, smart_query = ?, sort_order = ?
         WHERE id = ?`,
      ).run(
        body.name?.trim() || current.name,
        body.description === undefined ? current.description : body.description,
        body.icon === undefined ? current.icon : body.icon,
        body.is_smart ?? current.is_smart,
        body.smart_query === undefined ? current.smart_query : body.smart_query,
        body.sort_order === undefined ? current.sort_order : body.sort_order,
        params.id,
      );

      reply.send(getCollectionRow(params.id));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.delete('/collections/:id', async (req, reply) => {
    try {
      const params = CollectionIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const existed = db.prepare('SELECT id FROM collections WHERE id = ?').get(params.id) as { id: number } | undefined;
      if (!existed) return reply.code(404).send({ error: 'Not Found' });

      db.prepare('DELETE FROM collections WHERE id = ?').run(params.id);
      reply.send({ ok: true, id: params.id });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });
};
