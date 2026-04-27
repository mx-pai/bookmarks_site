import type Database from 'better-sqlite3';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { getDb } from '../db';
import {
  CreateTagBodySchema,
  MergeTagBodySchema,
  PatchTagBodySchema,
  TagIdParamsSchema,
} from '../schema';
import { slugify } from '../utils/slug';
import { zodBadRequest } from './_util';

type TagRecord = {
  id: number;
  name: string;
  slug: string;
  color: string | null;
  emoji: string | null;
  parent_id: number | null;
  description: string | null;
  created_at: string;
  bookmark_count: number;
};

function uniqueTagSlug(db: Database.Database, raw: string, excludeId?: number) {
  const base = slugify(raw);
  let slug = base;
  let index = 2;
  while (true) {
    const existed = db
      .prepare('SELECT id FROM tags WHERE slug = ?')
      .get(slug) as { id: number } | undefined;
    if (!existed || existed.id === excludeId) return slug;
    slug = `${base}-${index}`;
    index += 1;
  }
}

function syncBookmarkTopics(db: Database.Database, bookmarkIds: number[]) {
  if (!bookmarkIds.length) return;
  const selectPrimaryTag = db.prepare(`
    SELECT t.name
    FROM bookmark_tags bt
    JOIN tags t ON t.id = bt.tag_id
    WHERE bt.bookmark_id = ?
    ORDER BY bt.created_at ASC, t.id ASC
    LIMIT 1
  `);
  const updateTopic = db.prepare(
    "UPDATE bookmarks SET topic = ?, updated_at = datetime('now') WHERE id = ?",
  );

  const tx = db.transaction((ids: number[]) => {
    for (const bookmarkId of ids) {
      const row = selectPrimaryTag.get(bookmarkId) as { name: string } | undefined;
      updateTopic.run(row?.name ?? null, bookmarkId);
    }
  });

  tx(Array.from(new Set(bookmarkIds)));
}

function getTagRow(db: Database.Database, id: number) {
  return db
    .prepare(
      `SELECT
         t.*,
         COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bt.bookmark_id END) AS bookmark_count
       FROM tags t
       LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
       LEFT JOIN bookmarks b ON b.id = bt.bookmark_id
       WHERE t.id = ?
       GROUP BY t.id`,
    )
    .get(id) as TagRecord | undefined;
}

export const tagsRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const db = getDb();

  app.get('/tags', async () => {
    const items = db.prepare(`
      SELECT
        t.*,
        COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bt.bookmark_id END) AS bookmark_count
      FROM tags t
      LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
      LEFT JOIN bookmarks b ON b.id = bt.bookmark_id
      GROUP BY t.id
      ORDER BY bookmark_count DESC, t.name COLLATE NOCASE ASC
    `).all() as TagRecord[];

    return { items };
  });

  app.post('/tags', async (req, reply) => {
    try {
      const body = CreateTagBodySchema.parse((req as { body?: unknown }).body ?? {});
      const slug = uniqueTagSlug(db, body.slug ?? body.name);
      const result = db
        .prepare(
          `INSERT INTO tags (name, slug, color, emoji, parent_id, description)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          body.name.trim(),
          slug,
          body.color?.trim() || null,
          body.emoji?.trim() || null,
          body.parent_id ?? null,
          body.description?.trim() || null,
        );

      reply.code(201).send(getTagRow(db, Number(result.lastInsertRowid)));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.post('/tags/merge', async (req, reply) => {
    try {
      const body = MergeTagBodySchema.parse((req as { body?: unknown }).body ?? {});
      if (body.from === body.to) return reply.code(400).send({ error: 'Bad Request', message: 'from and to must differ' });

      const fromTag = db.prepare('SELECT id, name FROM tags WHERE id = ?').get(body.from) as { id: number; name: string } | undefined;
      const toTag = db.prepare('SELECT id, name FROM tags WHERE id = ?').get(body.to) as { id: number; name: string } | undefined;
      if (!fromTag || !toTag) return reply.code(404).send({ error: 'Not Found' });

      const bookmarkIds = db
        .prepare('SELECT bookmark_id FROM bookmark_tags WHERE tag_id = ?')
        .all(body.from)
        .map((row) => (row as { bookmark_id: number }).bookmark_id);

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id, confidence, source)
           SELECT bookmark_id, ?, confidence, source
           FROM bookmark_tags
           WHERE tag_id = ?`,
        ).run(body.to, body.from);
        db.prepare('DELETE FROM bookmark_tags WHERE tag_id = ?').run(body.from);
        db.prepare("UPDATE bookmarks SET topic = ?, updated_at = datetime('now') WHERE topic = ?").run(
          toTag.name,
          fromTag.name,
        );
        db.prepare('DELETE FROM tags WHERE id = ?').run(body.from);
      });

      tx();
      syncBookmarkTopics(db, bookmarkIds);
      reply.send({ ok: true, from: fromTag.id, to: toTag.id });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.patch('/tags/:id', async (req, reply) => {
    try {
      const params = TagIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const body = PatchTagBodySchema.parse((req as { body?: unknown }).body ?? {});
      const current = db.prepare('SELECT * FROM tags WHERE id = ?').get(params.id) as TagRecord | undefined;
      if (!current) return reply.code(404).send({ error: 'Not Found' });

      const nextName = body.name?.trim() || current.name;
      const nextSlug = body.slug ? uniqueTagSlug(db, body.slug, params.id) : current.slug;
      db.prepare(
        `UPDATE tags
         SET name = ?, slug = ?, color = ?, emoji = ?, parent_id = ?, description = ?
         WHERE id = ?`,
      ).run(
        nextName,
        nextSlug,
        body.color === undefined ? current.color : body.color,
        body.emoji === undefined ? current.emoji : body.emoji,
        body.parent_id === undefined ? current.parent_id : body.parent_id,
        body.description === undefined ? current.description : body.description,
        params.id,
      );

      if (nextName !== current.name) {
        db.prepare("UPDATE bookmarks SET topic = ?, updated_at = datetime('now') WHERE topic = ?").run(
          nextName,
          current.name,
        );
      }

      reply.send(getTagRow(db, params.id));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.delete('/tags/:id', async (req, reply) => {
    try {
      const params = TagIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const current = db.prepare('SELECT id, name FROM tags WHERE id = ?').get(params.id) as { id: number; name: string } | undefined;
      if (!current) return reply.code(404).send({ error: 'Not Found' });

      const bookmarkIds = db
        .prepare('SELECT bookmark_id FROM bookmark_tags WHERE tag_id = ?')
        .all(params.id)
        .map((row) => (row as { bookmark_id: number }).bookmark_id);

      db.prepare('DELETE FROM tags WHERE id = ?').run(params.id);
      syncBookmarkTopics(db, bookmarkIds);
      if (bookmarkIds.length) {
        const placeholders = bookmarkIds.map(() => '?').join(',');
        db.prepare(
          `UPDATE bookmarks
           SET topic = NULL, updated_at = datetime('now')
           WHERE topic = ? AND id NOT IN (${placeholders})`,
        ).run(current.name, ...bookmarkIds);
      } else {
        db.prepare(
          "UPDATE bookmarks SET topic = NULL, updated_at = datetime('now') WHERE topic = ?",
        ).run(current.name);
      }

      reply.send({ ok: true, id: params.id });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });
};
