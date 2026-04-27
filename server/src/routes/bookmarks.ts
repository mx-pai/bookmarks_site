import type Database from 'better-sqlite3';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';

import { getDb } from '../db';
import {
  AddBookmarkTagBodySchema,
  BookmarkBatchBodySchema,
  BookmarkIdParamsSchema,
  BookmarkPrefillQuerySchema,
  BookmarkTagParamsSchema,
  BookmarksQuerySchema,
  CreateBookmarkBodySchema,
  PatchBookmarkBodySchema,
  StatusEnum,
  UrlTypeEnum,
  parseCsv,
  parseCsvEnum,
} from '../schema';
import { buildFtsQuery } from '../utils/fts';
import { getBookmarkMetadataPrefill } from '../utils/metadata';
import { slugify } from '../utils/slug';
import { safeUrlDomain, safeUrlHost } from '../utils/url';
import { refreshBookmarkFavicon } from './favicon';
import { zodBadRequest } from './_util';

type BookmarkRecord = Record<string, unknown> & { id: number };

type TagInput = { tag?: string; tag_id?: number };

function syncBookmarkTopics(db: Database.Database, bookmarkIds: number[]) {
  if (!bookmarkIds.length) return;
  const ids = Array.from(new Set(bookmarkIds));
  const selectPrimary = db.prepare(`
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
  const tx = db.transaction((input: number[]) => {
    for (const bookmarkId of input) {
      const row = selectPrimary.get(bookmarkId) as { name: string } | undefined;
      updateTopic.run(row?.name ?? null, bookmarkId);
    }
  });
  tx(ids);
}

function decorateBookmarks(db: Database.Database, rows: BookmarkRecord[]) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const tags = db.prepare(`
    SELECT bt.bookmark_id, t.id, t.name, t.slug, t.color, t.emoji
    FROM bookmark_tags bt
    JOIN tags t ON t.id = bt.tag_id
    WHERE bt.bookmark_id IN (${placeholders})
    ORDER BY t.name COLLATE NOCASE ASC
  `).all(...ids) as Array<Record<string, unknown> & { bookmark_id: number }>;
  const collections = db.prepare(`
    SELECT bc.bookmark_id, c.id, c.name, c.icon
    FROM bookmark_collections bc
    JOIN collections c ON c.id = bc.collection_id
    WHERE bc.bookmark_id IN (${placeholders})
    ORDER BY COALESCE(c.sort_order, 999999) ASC, c.name COLLATE NOCASE ASC
  `).all(...ids) as Array<Record<string, unknown> & { bookmark_id: number }>;

  const tagMap = new Map<number, Array<Record<string, unknown>>>();
  const collectionMap = new Map<number, Array<Record<string, unknown>>>();
  for (const row of tags) {
    const list = tagMap.get(row.bookmark_id) ?? [];
    list.push({ id: row.id, name: row.name, slug: row.slug, color: row.color, emoji: row.emoji });
    tagMap.set(row.bookmark_id, list);
  }
  for (const row of collections) {
    const list = collectionMap.get(row.bookmark_id) ?? [];
    list.push({ id: row.id, name: row.name, icon: row.icon });
    collectionMap.set(row.bookmark_id, list);
  }

  return rows.map((row) => ({
    ...row,
    tags: tagMap.get(row.id) ?? [],
    collections: collectionMap.get(row.id) ?? [],
  }));
}

function getBookmarkById(db: Database.Database, id: number) {
  const row = db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(id) as BookmarkRecord | undefined;
  return row ? decorateBookmarks(db, [row])[0] : undefined;
}

function uniqueTagSlug(db: Database.Database, raw: string) {
  const base = slugify(raw);
  let slug = base;
  let index = 2;
  while (db.prepare('SELECT 1 FROM tags WHERE slug = ?').get(slug)) {
    slug = `${base}-${index}`;
    index += 1;
  }
  return slug;
}

function lookupTagId(db: Database.Database, input: TagInput, createMissing: boolean) {
  if (input.tag_id) {
    const existed = db.prepare('SELECT id FROM tags WHERE id = ?').get(input.tag_id) as { id: number } | undefined;
    if (!existed) throw new Error('Tag not found');
    return existed.id;
  }

  const name = input.tag?.trim();
  if (!name) throw new Error('tag or tag_id required');
  const existed = db
    .prepare('SELECT id FROM tags WHERE name = ? OR slug = ? LIMIT 1')
    .get(name, name) as { id: number } | undefined;
  if (existed) return existed.id;
  if (!createMissing) throw new Error('Tag not found');

  const slug = uniqueTagSlug(db, name);
  const result = db.prepare('INSERT INTO tags (name, slug) VALUES (?, ?)').run(name, slug);
  return Number(result.lastInsertRowid);
}

async function deriveBookmarkTitle(url: string, preferred?: string) {
  if (preferred?.trim()) return preferred.trim();
  try {
    const prefill = await getBookmarkMetadataPrefill(url);
    if (prefill.title?.trim()) return prefill.title.trim();
    return safeUrlHost(prefill.finalUrl) ?? safeUrlHost(url) ?? url;
  } catch {
    return safeUrlHost(url) ?? url;
  }
}

export const bookmarksRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const db = getDb();

  app.get('/bookmarks', async (req, reply) => {
    try {
      const query = BookmarksQuerySchema.parse((req as { query?: unknown }).query ?? {});
      const statuses = parseCsvEnum(parseCsv(query.status), StatusEnum.options);
      const types = parseCsvEnum(parseCsv(query.type), UrlTypeEnum.options);
      const topics = parseCsv(query.topic);
      const where = [query.view === 'trash' || query.deleted === 'true' ? 'b.deleted_at IS NOT NULL' : 'b.deleted_at IS NULL'];
      const args: Array<string | number> = [];

      if (query.tag) {
        where.push('EXISTS (SELECT 1 FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id AND t.slug = ?)');
        args.push(query.tag);
      }
      if (query.collection) {
        where.push('EXISTS (SELECT 1 FROM bookmark_collections bc WHERE bc.bookmark_id = b.id AND bc.collection_id = ?)');
        args.push(query.collection);
      }
      if (statuses.length) {
        where.push(`b.status IN (${statuses.map(() => '?').join(',')})`);
        args.push(...statuses);
      }
      if (types.length) {
        where.push(`b.url_type IN (${types.map(() => '?').join(',')})`);
        args.push(...types);
      }
      if (topics.length) {
        where.push(`COALESCE(NULLIF(b.topic, ''), '(none)') IN (${topics.map(() => '?').join(',')})`);
        args.push(...topics);
      }
      if (query.favorite) {
        where.push('COALESCE(b.is_favorite, 0) = ?');
        args.push(query.favorite === 'true' ? 1 : 0);
      }
      if (query.q?.trim()) {
        const text = query.q.trim();
        const like = `%${text.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
        const fts = buildFtsQuery(text);
        if (fts) {
          where.push(`(
            EXISTS (SELECT 1 FROM bookmarks_fts WHERE rowid = b.id AND bookmarks_fts MATCH ?)
            OR EXISTS (
              SELECT 1 FROM bookmark_tags bt
              JOIN tags t ON t.id = bt.tag_id
              WHERE bt.bookmark_id = b.id AND (t.name LIKE ? ESCAPE '\\' OR t.slug LIKE ? ESCAPE '\\')
            )
          )`);
          args.push(fts, like, like);
        }
      }

      const whereSql = `WHERE ${where.join(' AND ')}`;
      const orderSql = {
        domain: 'ORDER BY b.domain IS NULL, b.domain ASC, b.id DESC',
        availability: `ORDER BY CASE b.status WHEN 'ok' THEN 1 WHEN 'protected' THEN 2 WHEN 'bad' THEN 3 WHEN 'dead' THEN 4 WHEN 'invalid' THEN 5 ELSE 9 END ASC, b.updated_at DESC`,
        created_desc: 'ORDER BY b.created_at DESC, b.id DESC',
        updated_desc: 'ORDER BY b.updated_at DESC, b.id DESC',
        default: 'ORDER BY COALESCE(b.is_favorite, 0) DESC, b.updated_at DESC, b.id DESC',
      }[query.sort ?? 'default'];

      const total = db.prepare(`SELECT COUNT(1) AS c FROM bookmarks b ${whereSql}`).get(...args) as { c: number };
      const items = db.prepare(`SELECT b.* FROM bookmarks b ${whereSql} ${orderSql} LIMIT ? OFFSET ?`).all(
        ...args,
        query.limit,
        query.offset,
      ) as BookmarkRecord[];

      reply.send({ items: decorateBookmarks(db, items), total: total.c, limit: query.limit, offset: query.offset });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.get('/bookmarks/prefill', async (req, reply) => {
    try {
      const query = BookmarkPrefillQuerySchema.parse((req as { query?: unknown }).query ?? {});
      reply.send(await getBookmarkMetadataPrefill(query.url));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.post('/bookmarks', async (req, reply) => {
    try {
      const body = CreateBookmarkBodySchema.parse((req as { body?: unknown }).body ?? {});
      const title = await deriveBookmarkTitle(body.url, body.title);
      const domain = safeUrlDomain(body.url);
      const topic = body.tags[0]?.trim() || null;
      const result = db.prepare(
        `INSERT INTO bookmarks (title, url, domain, topic, description, note, is_favorite, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, 0, datetime('now'), datetime('now'))`,
      ).run(title, body.url, domain, topic, body.description?.trim() || null);
      const bookmarkId = Number(result.lastInsertRowid);
      for (const tag of body.tags) {
        const tagId = lookupTagId(db, { tag }, true);
        db.prepare('INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)').run(bookmarkId, tagId);
      }
      syncBookmarkTopics(db, [bookmarkId]);
      const created = getBookmarkById(db, bookmarkId);
      reply.code(201).send(created);
      if (created) {
        void refreshBookmarkFavicon({ id: created.id, url: body.url }).catch((err) => {
          app.log.warn({ err, bookmarkId: created.id }, 'failed to fetch favicon for new bookmark');
        });
      }
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.post('/bookmarks/batch', async (req, reply) => {
    try {
      const body = BookmarkBatchBodySchema.parse((req as { body?: unknown }).body ?? {});
      const ids = Array.from(new Set(body.ids));
      const now = new Date().toISOString();
      switch (body.action) {
        case 'delete':
          db.prepare(`UPDATE bookmarks SET deleted_at = ?, updated_at = datetime('now') WHERE id IN (${ids.map(() => '?').join(',')})`).run(now, ...ids);
          break;
        case 'restore':
          db.prepare(`UPDATE bookmarks SET deleted_at = NULL, updated_at = datetime('now') WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
          break;
        case 'addTag': {
          const tagId = lookupTagId(db, body.payload as TagInput, true);
          for (const id of ids) db.prepare('INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)').run(id, tagId);
          syncBookmarkTopics(db, ids);
          break;
        }
        case 'removeTag': {
          const tagId = lookupTagId(db, body.payload as TagInput, false);
          db.prepare(`DELETE FROM bookmark_tags WHERE tag_id = ? AND bookmark_id IN (${ids.map(() => '?').join(',')})`).run(tagId, ...ids);
          syncBookmarkTopics(db, ids);
          break;
        }
        case 'moveCollection': {
          const collectionId = Number((body.payload as { collection_id?: number; collectionId?: number })?.collection_id ?? (body.payload as { collectionId?: number })?.collectionId);
          if (!Number.isInteger(collectionId) || collectionId <= 0) throw new Error('collection_id required');
          const existed = db.prepare('SELECT id FROM collections WHERE id = ?').get(collectionId) as { id: number } | undefined;
          if (!existed) throw new Error('Collection not found');
          if ((body.payload as { replace?: boolean } | undefined)?.replace) {
            db.prepare(`DELETE FROM bookmark_collections WHERE bookmark_id IN (${ids.map(() => '?').join(',')})`).run(...ids);
          }
          for (const id of ids) db.prepare('INSERT OR IGNORE INTO bookmark_collections (bookmark_id, collection_id) VALUES (?, ?)').run(id, collectionId);
          break;
        }
      }
      reply.send({ ok: true, ids, action: body.action });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });
  app.get('/bookmarks/:id', async (req, reply) => {
    try {
      const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const row = getBookmarkById(db, params.id);
      if (!row) return reply.code(404).send({ error: 'Not Found' });
      reply.send(row);
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.patch('/bookmarks/:id', async (req, reply) => {
    try {
      const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const body = PatchBookmarkBodySchema.parse((req as { body?: unknown }).body ?? {});
      const current = db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(params.id) as BookmarkRecord | undefined;
      if (!current) return reply.code(404).send({ error: 'Not Found' });

      db.prepare(
        `UPDATE bookmarks
         SET title = ?, description = ?, note = ?, status = ?, is_favorite = ?, updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        body.title ?? current.title,
        body.description ?? current.description ?? null,
        body.note ?? current.note ?? null,
        body.status === undefined ? current.status ?? null : body.status,
        body.is_favorite ?? Number(current.is_favorite ?? 0),
        params.id,
      );

      reply.send(getBookmarkById(db, params.id));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.post('/bookmarks/:id/tags', async (req, reply) => {
    try {
      const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const body = AddBookmarkTagBodySchema.parse((req as { body?: unknown }).body ?? {});
      const existed = db.prepare('SELECT id FROM bookmarks WHERE id = ?').get(params.id) as { id: number } | undefined;
      if (!existed) return reply.code(404).send({ error: 'Not Found' });

      const tagId = lookupTagId(db, body, true);
      db.prepare('INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)').run(params.id, tagId);
      syncBookmarkTopics(db, [params.id]);
      reply.send(getBookmarkById(db, params.id));
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.delete('/bookmarks/:id/tags/:tagId', async (req, reply) => {
    try {
      const params = BookmarkTagParamsSchema.parse((req as { params?: unknown }).params ?? {});
      db.prepare('DELETE FROM bookmark_tags WHERE bookmark_id = ? AND tag_id = ?').run(params.id, params.tagId);
      syncBookmarkTopics(db, [params.id]);
      reply.send({ ok: true, id: params.id, tagId: params.tagId });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.delete('/bookmarks/:id', async (req, reply) => {
    try {
      const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const existed = db.prepare('SELECT id FROM bookmarks WHERE id = ?').get(params.id) as { id: number } | undefined;
      if (!existed) return reply.code(404).send({ error: 'Not Found' });

      const deletedAt = new Date().toISOString();
      db.prepare("UPDATE bookmarks SET deleted_at = ?, updated_at = datetime('now') WHERE id = ?").run(deletedAt, params.id);
      reply.send({ ok: true, id: params.id, undo_token: nanoid(12), deleted_at: deletedAt });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.post('/bookmarks/:id/restore', async (req, reply) => {
    try {
      const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const existed = db.prepare('SELECT id FROM bookmarks WHERE id = ?').get(params.id) as { id: number } | undefined;
      if (!existed) return reply.code(404).send({ error: 'Not Found' });

      db.prepare("UPDATE bookmarks SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ?").run(params.id);
      reply.send({ ok: true, id: params.id });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });

  app.delete('/bookmarks/:id/hard', async (req, reply) => {
    try {
      const params = BookmarkIdParamsSchema.parse((req as { params?: unknown }).params ?? {});
      const row = db.prepare('SELECT id, deleted_at FROM bookmarks WHERE id = ?').get(params.id) as { id: number; deleted_at: string | null } | undefined;
      if (!row) return reply.code(404).send({ error: 'Not Found' });
      if (!row.deleted_at) {
        return reply.code(400).send({ error: 'Bad Request', message: 'Only deleted item can be hard-deleted' });
      }

      db.prepare('DELETE FROM bookmarks WHERE id = ?').run(params.id);
      reply.send({ ok: true, id: params.id });
    } catch (err) {
      if (err instanceof z.ZodError || err instanceof Error) return zodBadRequest(reply, err);
      reply.code(500).send({ error: 'Internal Server Error' });
    }
  });
};
