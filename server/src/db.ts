import fs from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';

export type BookmarkStatus = 'ok' | 'protected' | 'bad' | 'dead' | 'invalid';
export type BookmarkUrlType = 'main' | 'article' | 'tool';

export type BookmarkRow = {
  id: number;
  title: string;
  url: string;
  domain: string | null;
  status: BookmarkStatus | null;
  http_code: number | null;
  final_url: string | null;
  url_type: BookmarkUrlType | null;
  topic: string | null;
  alt_url: string | null;
  alt_source: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;

  // v5 added columns (backward-compatible)
  description: string | null;
  note: string | null;
  is_favorite: number | null;
  favicon_path: string | null;
  favicon_failed_at: string | null;
  favicon_source: string | null;
};

let _db: Database.Database | null = null;

function resolveFromServerRoot(targetPath: string): string {
  const serverRootDir = path.resolve(__dirname, '..');
  return path.isAbsolute(targetPath) ? targetPath : path.resolve(serverRootDir, targetPath);
}

function getPaths() {
  const dataDir = process.env.DATA_DIR ? resolveFromServerRoot(process.env.DATA_DIR) : path.resolve(__dirname, '../data');
  const dbPath = process.env.DATABASE_PATH
    ? resolveFromServerRoot(process.env.DATABASE_PATH)
    : path.resolve(dataDir, 'bookmarks.db');
  const seedPath = process.env.SEED_PATH
    ? resolveFromServerRoot(process.env.SEED_PATH)
    : path.resolve(__dirname, '../data/seed.json');
  return { dataDir, dbPath, seedPath };
}

export function getDataDir(): string {
  return getPaths().dataDir;
}

export function resolveDataPath(...segments: string[]): string {
  return path.resolve(getDataDir(), ...segments);
}

export function getDb(): Database.Database {
  if (!_db) {
    const { dataDir, dbPath } = getPaths();
    fs.mkdirSync(dataDir, { recursive: true });
    _db = new Database(dbPath);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
  }
  return _db;
}

export function initDbAndSeedIfNeeded() {
  const db = getDb();
  ensureSchema(db);
  ensureFts(db);

  const countRow = db.prepare('SELECT COUNT(1) AS c FROM bookmarks').get() as { c: number };
  if (countRow.c === 0) {
    seedFromJson(db);
  }

  // Data migrations should run after seeding too.
  runDataMigrations(db);
  // Ensure FTS content is consistent with the latest data.
  rebuildFts(db);
}

function tableColumns(db: Database.Database, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function addColumnIfMissing(db: Database.Database, tableName: string, columnName: string, ddl: string) {
  const cols = tableColumns(db, tableName);
  if (cols.has(columnName)) return;
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${ddl};`);
}

function ensureSchema(db: Database.Database) {
  // Keep original bookmarks schema unchanged. Only add new columns and new tables.
  db.exec(`
CREATE TABLE IF NOT EXISTS bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  domain TEXT,
  status TEXT CHECK(status IN ('ok','protected','bad','dead','invalid')),
  http_code INTEGER,
  final_url TEXT,
  url_type TEXT CHECK(url_type IN ('main','article','tool')),
  topic TEXT,
  alt_url TEXT,
  alt_source TEXT,
  deleted_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_status ON bookmarks(status);
CREATE INDEX IF NOT EXISTS idx_topic ON bookmarks(topic);
CREATE INDEX IF NOT EXISTS idx_url_type ON bookmarks(url_type);
CREATE INDEX IF NOT EXISTS idx_deleted ON bookmarks(deleted_at);
`);

  // v5: add columns (backward-compatible)
  addColumnIfMissing(db, 'bookmarks', 'description', `description TEXT`);
  addColumnIfMissing(db, 'bookmarks', 'note', `note TEXT`);
  addColumnIfMissing(db, 'bookmarks', 'is_favorite', `is_favorite INTEGER DEFAULT 0`);
  addColumnIfMissing(db, 'bookmarks', 'favicon_path', `favicon_path TEXT`);
  addColumnIfMissing(db, 'bookmarks', 'favicon_failed_at', `favicon_failed_at TEXT`);
  addColumnIfMissing(db, 'bookmarks', 'favicon_source', `favicon_source TEXT`);

  // v5 tables
  db.exec(`
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  color TEXT,
  emoji TEXT,
  parent_id INTEGER,
  description TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(parent_id) REFERENCES tags(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_slug ON tags(slug);
CREATE INDEX IF NOT EXISTS idx_tags_name ON tags(name);

CREATE TABLE IF NOT EXISTS bookmark_tags (
  bookmark_id INTEGER NOT NULL,
  tag_id INTEGER NOT NULL,
  confidence REAL DEFAULT 1.0,
  source TEXT DEFAULT 'user' CHECK(source IN ('user','ai','rule')),
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (bookmark_id, tag_id),
  FOREIGN KEY(bookmark_id) REFERENCES bookmarks(id) ON DELETE CASCADE,
  FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_bookmark_tags_tag_id ON bookmark_tags(tag_id);

CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  icon TEXT,
  is_smart INTEGER DEFAULT 0,
  smart_query TEXT,
  sort_order INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_collections_name ON collections(name);

CREATE TABLE IF NOT EXISTS bookmark_collections (
  bookmark_id INTEGER NOT NULL,
  collection_id INTEGER NOT NULL,
  sort_order INTEGER,
  PRIMARY KEY (bookmark_id, collection_id),
  FOREIGN KEY(bookmark_id) REFERENCES bookmarks(id) ON DELETE CASCADE,
  FOREIGN KEY(collection_id) REFERENCES collections(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_bookmark_collections_collection_id ON bookmark_collections(collection_id);

CREATE TABLE IF NOT EXISTS favicon_domain_cache (
  domain TEXT PRIMARY KEY,
  favicon_path TEXT,
  source TEXT,
  fetched_at TEXT NOT NULL,
  failed_at TEXT
);

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bookmark_id INTEGER NOT NULL,
  captured_at TEXT DEFAULT (datetime('now')),
  wayback_url TEXT,
  readable_md TEXT,
  FOREIGN KEY(bookmark_id) REFERENCES bookmarks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_snapshots_bookmark_id ON snapshots(bookmark_id);
`);
}

function ensureFts(db: Database.Database) {
  // FTS5 virtual table
  db.exec(`
CREATE VIRTUAL TABLE IF NOT EXISTS bookmarks_fts USING fts5(
  title,
  description,
  url,
  content='bookmarks',
  content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS bookmarks_fts_ai AFTER INSERT ON bookmarks BEGIN
  INSERT INTO bookmarks_fts(rowid, title, description, url)
  VALUES (new.id, new.title, new.description, new.url);
END;

CREATE TRIGGER IF NOT EXISTS bookmarks_fts_ad AFTER DELETE ON bookmarks BEGIN
  INSERT INTO bookmarks_fts(bookmarks_fts, rowid, title, description, url)
  VALUES('delete', old.id, old.title, old.description, old.url);
END;

CREATE TRIGGER IF NOT EXISTS bookmarks_fts_au AFTER UPDATE ON bookmarks BEGIN
  INSERT INTO bookmarks_fts(bookmarks_fts, rowid, title, description, url)
  VALUES('delete', old.id, old.title, old.description, old.url);
  INSERT INTO bookmarks_fts(rowid, title, description, url)
  VALUES (new.id, new.title, new.description, new.url);
END;
`);
}

function rebuildFts(db: Database.Database) {
  // For ~1k rows, rebuilding is cheap and ensures consistency.
  db.exec(`INSERT INTO bookmarks_fts(bookmarks_fts) VALUES('rebuild');`);
}

function slugify(raw: string) {
  const s = raw.trim().toLowerCase();
  const cleaned = s
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || encodeURIComponent(raw.trim()).replace(/%/g, '').toLowerCase();
}

function runDataMigrations(db: Database.Database) {
  // Migrate bookmarks.topic -> tags + bookmark_tags (idempotent)
  const topicRows = db
    .prepare(`SELECT DISTINCT topic FROM bookmarks WHERE topic IS NOT NULL AND TRIM(topic) <> ''`)
    .all() as Array<{ topic: string }>;

  if (topicRows.length === 0) return;

  const getTagByName = db.prepare(`SELECT id, slug FROM tags WHERE name = ? LIMIT 1`);
  const getTagBySlug = db.prepare(`SELECT id, slug FROM tags WHERE slug = ? LIMIT 1`);
  const insertTag = db.prepare(`INSERT INTO tags (name, slug) VALUES (?, ?)`);

  const insertRel = db.prepare(
    `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id, confidence, source) VALUES (?, ?, 1.0, 'rule')`,
  );

  const allBookmarks = db
    .prepare(`SELECT id, topic FROM bookmarks WHERE topic IS NOT NULL AND TRIM(topic) <> ''`)
    .all() as Array<{ id: number; topic: string }>;

  const tx = db.transaction(() => {
    const usedSlugs = new Set<string>();

    // Preload existing slugs
    const existing = db.prepare(`SELECT slug FROM tags`).all() as Array<{ slug: string }>;
    for (const r of existing) usedSlugs.add(r.slug);

    const ensureTagId = (name: string) => {
      const existedByName = getTagByName.get(name) as { id: number; slug: string } | undefined;
      if (existedByName) return existedByName.id;

      const baseSlug = slugify(name);
      let slug = baseSlug;
      for (let i = 2; usedSlugs.has(slug); i += 1) {
        slug = `${baseSlug}-${i}`;
      }

      const existedBySlug = getTagBySlug.get(slug) as { id: number } | undefined;
      if (existedBySlug) return existedBySlug.id;

      insertTag.run(name, slug);
      usedSlugs.add(slug);

      const inserted = getTagBySlug.get(slug) as { id: number } | undefined;
      if (!inserted) throw new Error('Failed to create tag');
      return inserted.id;
    };

    const topicToTagId = new Map<string, number>();
    for (const r of topicRows) {
      const name = r.topic.trim();
      if (!name) continue;
      const id = ensureTagId(name);
      topicToTagId.set(name, id);
    }

    for (const b of allBookmarks) {
      const name = b.topic.trim();
      const tagId = topicToTagId.get(name);
      if (!tagId) continue;
      insertRel.run(b.id, tagId);
    }
  });

  tx();
}

function seedFromJson(db: Database.Database) {
  const { seedPath } = getPaths();
  if (!fs.existsSync(seedPath)) {
    throw new Error(`Seed file not found: ${seedPath}`);
  }

  const raw = fs.readFileSync(seedPath, 'utf-8');
  const parsed = JSON.parse(raw) as unknown;
  const arr: Array<Record<string, unknown>> = Array.isArray(parsed)
    ? (parsed as Array<Record<string, unknown>>)
    : Array.isArray((parsed as { items?: unknown })?.items)
      ? ((parsed as { items: Array<Record<string, unknown>> }).items)
      : [];

  const insert = db.prepare(`
INSERT INTO bookmarks (
  title,
  url,
  domain,
  status,
  http_code,
  final_url,
  url_type,
  topic,
  alt_url,
  alt_source,
  deleted_at,
  created_at,
  updated_at,
  description,
  note,
  is_favorite
) VALUES (
  @title,
  @url,
  @domain,
  @status,
  @http_code,
  @final_url,
  @url_type,
  @topic,
  @alt_url,
  @alt_source,
  NULL,
  datetime('now'),
  datetime('now'),
  @description,
  @note,
  COALESCE(@is_favorite, 0)
);
`);

  const tx = db.transaction((items: Array<Record<string, unknown>>) => {
    for (const it of items) {
      const title = typeof it.title === 'string' ? it.title : '';
      const url = typeof it.url === 'string' ? it.url : '';
      if (!title || !url) continue;

      insert.run({
        title,
        url,
        domain: typeof it.domain === 'string' ? it.domain : null,
        status: typeof it.status === 'string' ? it.status : null,
        http_code: typeof it.http_code === 'number' ? it.http_code : null,
        final_url: typeof it.final_url === 'string' ? it.final_url : null,
        url_type: typeof it.url_type === 'string' ? it.url_type : null,
        topic: typeof it.topic === 'string' ? it.topic : null,
        alt_url: typeof it.alt_url === 'string' ? it.alt_url : null,
        alt_source: typeof it.alt_source === 'string' ? it.alt_source : null,
        description: typeof it.description === 'string' ? it.description : null,
        note: typeof it.note === 'string' ? it.note : null,
        is_favorite: typeof it.is_favorite === 'number' ? it.is_favorite : 0,
      });
    }
  });

  tx(arr);
}
