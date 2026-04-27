import fs from 'node:fs';
import path from 'node:path';

import type Database from 'better-sqlite3';

import { getDb, initDbAndSeedIfNeeded } from '../src/db';
import {
  BLOGGER_COLLECTION_ICON,
  BLOGGER_COLLECTION_NAME,
  canonicalizeSourceUrl,
  classifyBloggerLike,
  normalizeUrl,
  isRootishPath,
} from '../src/utils/curation-rules';

type BookmarkRecord = {
  id: number;
  title: string;
  url: string;
  domain: string | null;
  topic: string | null;
  description: string | null;
  deleted_at: string | null;
  tag_names: string | null;
  collection_names: string | null;
};

type CollectionRecord = {
  id: number;
  name: string;
  description: string | null;
  icon: string | null;
  bookmark_count: number;
};

type TagRecord = {
  id: number;
  name: string;
  bookmark_count: number;
};

type BookmarkInfo = BookmarkRecord & {
  collections: string[];
  tags: string[];
};

type HistorySourceInput = {
  label: string;
  url: string;
  source: 'history-list' | 'rss-tracker';
  rssUrl?: string;
  description?: string;
};

type SourceEvaluation = {
  label: string;
  inputUrl: string;
  canonicalUrl: string;
  existingBookmarkId: number | null;
  existingBookmarkTitle: string | null;
  include: boolean;
  reason: string;
  createdBookmarkId: number | null;
  createdTitle: string | null;
};

type BloggerCandidate = {
  bookmarkId: number;
  title: string;
  url: string;
  reason: string;
};

type CorrectionAction = {
  type: 'merge-tag' | 'topic-sync' | 'blogger-collection-prune';
  detail: string;
};

type PageMeta = {
  title: string | null;
  finalUrl: string;
};

type DuplicateTagPlan = {
  from: TagRecord;
  to: TagRecord;
  reason: string;
};

type TopicSyncPlan = {
  bookmarkId: number;
  title: string;
  url: string;
  beforeTopic: string | null;
  afterTopic: string | null;
  reason: string;
};

type Report = {
  generated_at: string;
  apply: boolean;
  blogger_rules: string[];
  sql_checks: Record<string, string>;
  before: {
    active_bookmarks: number;
    blogger_collection_count: number;
    blogger_topic_mismatch_count: number;
    duplicate_tag_groups: number;
    top_collections: Array<{ id: number; name: string; bookmark_count: number }>;
    top_tags: Array<{ id: number; name: string; bookmark_count: number }>;
  };
  after: {
    active_bookmarks: number;
    blogger_collection_count: number;
    blogger_topic_mismatch_count: number;
    duplicate_tag_groups: number;
  };
  blogger_collection: {
    id: number;
    name: string;
    created: boolean;
    matched_bookmarks: number;
    added_relations: number;
    removed_relations: number;
  };
  rss_sources: {
    total_considered: number;
    added: SourceEvaluation[];
    already_present: SourceEvaluation[];
    filtered_out: SourceEvaluation[];
  };
  blogger_samples: BloggerCandidate[];
  corrections: {
    duplicate_tags_before: DuplicateTagPlan[];
    duplicate_tags_applied: DuplicateTagPlan[];
    topic_sync_before: TopicSyncPlan[];
    topic_sync_applied: TopicSyncPlan[];
    blogger_pruned_ids: number[];
    actions: CorrectionAction[];
  };
};

type RssTrackerEntry = {
  blog_name?: string;
  rss_url?: string;
  description?: string;
};

const REPORT_DIR = path.resolve(__dirname, '../../../archive/2026-04-26/bookmarks_site_build/v5');
const REPORT_JSON_PATH = path.resolve(REPORT_DIR, 'curation-2026-04-27-report.json');
const REPORT_MD_PATH = path.resolve(REPORT_DIR, 'curation-2026-04-27-report.md');
const FETCH_TIMEOUT_MS = 5000;
const EXPLICIT_HISTORY_SOURCES: HistorySourceInput[] = [
  { label: '白宦成', url: 'https://www.ixiqin.com/feed', source: 'history-list', rssUrl: 'https://www.ixiqin.com/feed' },
  { label: 'roriri.one', url: 'https://roriri.one/', source: 'history-list' },
  { label: 'hsu.cy', url: 'https://hsu.cy/', source: 'history-list' },
  { label: 'shkspr.mobi/blog', url: 'https://shkspr.mobi/blog/', source: 'history-list' },
  { label: 'notes.bub.build', url: 'https://notes.bub.build/', source: 'history-list' },
  { label: 'sorrycc.com', url: 'https://sorrycc.com/', source: 'history-list' },
  { label: 'blog.inoki.cc', url: 'https://blog.inoki.cc/', source: 'history-list' },
  { label: 'limboy.me', url: 'https://limboy.me/', source: 'history-list' },
];


function splitNames(value: string | null): string[] {
  return value ? value.split(',').map((item) => item.trim()).filter(Boolean) : [];
}

function toBookmarkInfo(row: BookmarkRecord): BookmarkInfo {
  return {
    ...row,
    collections: splitNames(row.collection_names),
    tags: splitNames(row.tag_names),
  };
}

function loadBookmarks(db: Database.Database): BookmarkInfo[] {
  const rows = db.prepare(`
    SELECT
      b.id,
      b.title,
      b.url,
      b.domain,
      b.topic,
      b.description,
      b.deleted_at,
      GROUP_CONCAT(DISTINCT t.name) AS tag_names,
      GROUP_CONCAT(DISTINCT c.name) AS collection_names
    FROM bookmarks b
    LEFT JOIN bookmark_tags bt ON bt.bookmark_id = b.id
    LEFT JOIN tags t ON t.id = bt.tag_id
    LEFT JOIN bookmark_collections bc ON bc.bookmark_id = b.id
    LEFT JOIN collections c ON c.id = bc.collection_id
    WHERE b.deleted_at IS NULL
    GROUP BY b.id
    ORDER BY b.id ASC
  `).all() as BookmarkRecord[];
  return rows.map(toBookmarkInfo);
}

function loadCollections(db: Database.Database): CollectionRecord[] {
  return db.prepare(`
    SELECT
      c.id,
      c.name,
      c.description,
      c.icon,
      COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bc.bookmark_id END) AS bookmark_count
    FROM collections c
    LEFT JOIN bookmark_collections bc ON bc.collection_id = c.id
    LEFT JOIN bookmarks b ON b.id = bc.bookmark_id
    GROUP BY c.id
    ORDER BY bookmark_count DESC, c.name COLLATE NOCASE ASC
  `).all() as CollectionRecord[];
}

function loadTags(db: Database.Database): TagRecord[] {
  return db.prepare(`
    SELECT
      t.id,
      t.name,
      COUNT(DISTINCT CASE WHEN b.deleted_at IS NULL THEN bt.bookmark_id END) AS bookmark_count
    FROM tags t
    LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
    LEFT JOIN bookmarks b ON b.id = bt.bookmark_id
    GROUP BY t.id
    ORDER BY bookmark_count DESC, t.name COLLATE NOCASE ASC
  `).all() as TagRecord[];
}


function normalizeTagKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function findDuplicateTagPlans(tags: TagRecord[]): DuplicateTagPlan[] {
  const groups = new Map<string, TagRecord[]>();
  for (const tag of tags) {
    const key = normalizeTagKey(tag.name);
    const list = groups.get(key) ?? [];
    list.push(tag);
    groups.set(key, list);
  }

  const plans: DuplicateTagPlan[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const uniqueNames = new Set(group.map((tag) => tag.name.trim().toLowerCase()));
    if (uniqueNames.size < 2) continue;
    const ordered = [...group].sort((left, right) => {
      if (right.bookmark_count !== left.bookmark_count) return right.bookmark_count - left.bookmark_count;
      return left.id - right.id;
    });
    const target = ordered[0];
    for (const source of ordered.slice(1)) {
      plans.push({
        from: source,
        to: target,
        reason: `名称仅大小写/空白差异（${source.name} → ${target.name}）`,
      });
    }
  }
  return plans;
}

function findTopicSyncPlans(bookmarks: BookmarkInfo[]): TopicSyncPlan[] {
  const plans: TopicSyncPlan[] = [];
  for (const bookmark of bookmarks) {
    if (!bookmark.tags.length && !bookmark.topic) continue;
    const primaryTag = bookmark.tags[0] ?? null;
    if (!bookmark.topic && primaryTag) {
      plans.push({
        bookmarkId: bookmark.id,
        title: bookmark.title,
        url: bookmark.url,
        beforeTopic: null,
        afterTopic: primaryTag,
        reason: '存在标签但 topic 为空，按主标签回填',
      });
      continue;
    }
    if (bookmark.topic && bookmark.tags.length === 0) continue;
    if (bookmark.topic && primaryTag && bookmark.topic !== primaryTag) {
      plans.push({
        bookmarkId: bookmark.id,
        title: bookmark.title,
        url: bookmark.url,
        beforeTopic: bookmark.topic,
        afterTopic: primaryTag,
        reason: 'topic 与首个标签不一致，按现有标签顺序修正',
      });
    }
  }
  return plans;
}

async function fetchPageMeta(url: string): Promise<PageMeta> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; BookmarksSite/5.3; +https://bookmarks.local)',
        accept: 'text/html,application/xhtml+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
      },
    });
    const finalUrl = response.url || url;
    const contentType = response.headers.get('content-type') ?? '';
    const body = await response.text();
    if (contentType.includes('xml')) {
      const channelTitle = body.match(/<channel>[\s\S]*?<title>([^<]+)<\/title>/i)?.[1]?.trim();
      const feedTitle = body.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
      return { finalUrl, title: channelTitle ?? feedTitle ?? null };
    }
    const htmlTitle = body.match(/<title>([^<]+)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() ?? null;
    return { finalUrl, title: htmlTitle };
  } catch {
    return { finalUrl: url, title: null };
  } finally {
    clearTimeout(timer);
  }
}

function uniqueHistorySources(): HistorySourceInput[] {
  const trackerPath = path.resolve(__dirname, '../../../data_lake/crawls/rss_tracker/rss_sources.json');
  const trackerRaw = fs.readFileSync(trackerPath, 'utf8');
  const trackerEntries = JSON.parse(trackerRaw) as RssTrackerEntry[];
  const all = [
    ...EXPLICIT_HISTORY_SOURCES,
    ...trackerEntries
      .filter((entry) => typeof entry.rss_url === 'string' && entry.rss_url.trim())
      .map((entry) => ({
        label: entry.blog_name?.trim() || entry.rss_url!.trim(),
        url: entry.rss_url!.trim(),
        source: 'rss-tracker' as const,
        rssUrl: entry.rss_url!.trim(),
        description: entry.description?.trim(),
      })),
  ];

  const seen = new Set<string>();
  const deduped: HistorySourceInput[] = [];
  for (const item of all) {
    const canonicalUrl = canonicalizeSourceUrl(item.url);
    if (seen.has(canonicalUrl)) continue;
    seen.add(canonicalUrl);
    deduped.push(item);
  }
  return deduped;
}

function findExistingBookmark(bookmarks: BookmarkInfo[], canonicalUrl: string): BookmarkInfo | null {
  const exact = bookmarks.find((bookmark) => normalizeUrl(bookmark.url) === canonicalUrl);
  if (exact) return exact;
  const target = new URL(canonicalUrl);
  const sameHostRootish = bookmarks.find((bookmark) => {
    const bookmarkUrl = new URL(normalizeUrl(bookmark.url));
    return bookmarkUrl.hostname.toLowerCase() === target.hostname.toLowerCase() && isRootishPath(bookmarkUrl.pathname);
  });
  return sameHostRootish ?? null;
}

function ensureCollection(db: Database.Database, collections: CollectionRecord[], apply: boolean): { id: number; name: string; created: boolean } {
  const existing = collections.find((collection) => collection.name.trim() === BLOGGER_COLLECTION_NAME);
  if (existing) {
    return { id: existing.id, name: existing.name, created: false };
  }
  if (!apply) {
    return { id: -1, name: BLOGGER_COLLECTION_NAME, created: false };
  }

  const result = db.prepare(
    `INSERT INTO collections (name, description, icon, is_smart, smart_query, sort_order)
     VALUES (?, ?, ?, 0, NULL, NULL)`,
  ).run(BLOGGER_COLLECTION_NAME, '个人博客、作者主页与内容创作者主页', BLOGGER_COLLECTION_ICON);
  return { id: Number(result.lastInsertRowid), name: BLOGGER_COLLECTION_NAME, created: true };
}

function insertBookmark(db: Database.Database, payload: { title: string; url: string; description: string | null }) {
  const normalizedUrl = normalizeUrl(payload.url);
  const domain = new URL(normalizedUrl).hostname.toLowerCase();
  const result = db.prepare(
    `INSERT INTO bookmarks (title, url, domain, url_type, topic, description, note, is_favorite, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, 'main', NULL, ?, NULL, 0, NULL, datetime('now'), datetime('now'))`,
  ).run(payload.title, normalizedUrl, domain, payload.description);
  return Number(result.lastInsertRowid);
}

function attachToCollection(db: Database.Database, bookmarkId: number, collectionId: number) {
  db.prepare('INSERT OR IGNORE INTO bookmark_collections (bookmark_id, collection_id) VALUES (?, ?)').run(bookmarkId, collectionId);
}

function detachFromCollection(db: Database.Database, bookmarkId: number, collectionId: number) {
  db.prepare('DELETE FROM bookmark_collections WHERE bookmark_id = ? AND collection_id = ?').run(bookmarkId, collectionId);
}

function mergeTag(db: Database.Database, plan: DuplicateTagPlan) {
  db.prepare(
    `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id, confidence, source)
     SELECT bookmark_id, ?, confidence, source
     FROM bookmark_tags
     WHERE tag_id = ?`,
  ).run(plan.to.id, plan.from.id);
  db.prepare('DELETE FROM bookmark_tags WHERE tag_id = ?').run(plan.from.id);
  db.prepare("UPDATE bookmarks SET topic = ?, updated_at = datetime('now') WHERE topic = ?").run(plan.to.name, plan.from.name);
  db.prepare('DELETE FROM tags WHERE id = ?').run(plan.from.id);
}

function syncTopic(db: Database.Database, plan: TopicSyncPlan) {
  db.prepare("UPDATE bookmarks SET topic = ?, updated_at = datetime('now') WHERE id = ?").run(plan.afterTopic, plan.bookmarkId);
}

function countBloggerCollection(db: Database.Database, collectionId: number): number {
  const row = db.prepare(`
    SELECT COUNT(DISTINCT bc.bookmark_id) AS count
    FROM bookmark_collections bc
    JOIN bookmarks b ON b.id = bc.bookmark_id
    WHERE bc.collection_id = ? AND b.deleted_at IS NULL
  `).get(collectionId) as { count: number };
  return row.count;
}

function countTopicMismatches(bookmarks: BookmarkInfo[]): number {
  return findTopicSyncPlans(bookmarks).length;
}

function buildMarkdownReport(report: Report): string {
  const lines = [
    `# 2026-04-27 数据整理报告`,
    '',
    `- 执行模式：${report.apply ? 'apply' : 'dry-run'}`,
    `- 博主收藏夹：${report.blogger_collection.name}（ID ${report.blogger_collection.id}）`,
    `- 博主条目：${report.after.blogger_collection_count}`,
    `- RSS 新增：${report.rss_sources.added.length}`,
    `- RSS 过滤：${report.rss_sources.filtered_out.length}`,
    '',
    '## 博主样本',
    ...report.blogger_samples.map((sample, index) => `${index + 1}. ${sample.title} | ${sample.url} | ${sample.reason}`),
    '',
    '## 分类修正动作',
    ...report.corrections.actions.map((action) => `- [${action.type}] ${action.detail}`),
  ];
  return `${lines.join('\n')}\n`;
}

async function main() {
  const apply = process.argv.includes('--apply');
  initDbAndSeedIfNeeded();
  const db = getDb();
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  const beforeCollections = loadCollections(db);
  const beforeTags = loadTags(db);
  const beforeBookmarks = loadBookmarks(db);
  const collectionInfo = ensureCollection(db, beforeCollections, apply);
  const explicitCanonicalUrls = new Set(uniqueHistorySources().map((source) => canonicalizeSourceUrl(source.url)));
  const explicitHosts = new Set([...explicitCanonicalUrls].map((url) => new URL(url).hostname.toLowerCase()));

  const duplicateTagPlans = findDuplicateTagPlans(beforeTags);
  const topicSyncPlans = findTopicSyncPlans(beforeBookmarks);
  const bloggerCandidates = beforeBookmarks
    .map((bookmark) => ({
      bookmarkId: bookmark.id,
      title: bookmark.title,
      url: bookmark.url,
      reason: classifyBloggerLike(bookmark, { explicitCanonicalUrls, explicitHosts }),
    }))
    .filter((item): item is BloggerCandidate => Boolean(item.reason));

  const bloggerCandidateIds = new Set(bloggerCandidates.map((item) => item.bookmarkId));
  const currentBloggerCollectionIds = new Set(
    beforeBookmarks.filter((bookmark) => bookmark.collections.includes(collectionInfo.name)).map((bookmark) => bookmark.id),
  );

  const sourceEvaluations: SourceEvaluation[] = [];
  const historySources = uniqueHistorySources();
  const mutableBookmarks = [...beforeBookmarks];
  for (const source of historySources) {
    const canonicalUrl = canonicalizeSourceUrl(source.url);
    const existing = findExistingBookmark(mutableBookmarks, canonicalUrl);
    if (existing) {
      sourceEvaluations.push({
        label: source.label,
        inputUrl: source.url,
        canonicalUrl,
        existingBookmarkId: existing.id,
        existingBookmarkTitle: existing.title,
        include: true,
        reason: '已存在于 bookmarks（按同域名博客主页匹配）',
        createdBookmarkId: null,
        createdTitle: null,
      });
      bloggerCandidateIds.add(existing.id);
      continue;
    }

    const pageMeta = await fetchPageMeta(canonicalUrl);
    const inferredTitle = pageMeta.title ?? source.label;
    const reason = classifyBloggerLike(
      { title: inferredTitle, url: canonicalUrl, description: source.description ?? null },
      { explicitCanonicalUrls, explicitHosts },
    );

    if (!reason) {
      sourceEvaluations.push({
        label: source.label,
        inputUrl: source.url,
        canonicalUrl,
        existingBookmarkId: null,
        existingBookmarkTitle: null,
        include: false,
        reason: '不满足保守博主识别规则，未纳入',
        createdBookmarkId: null,
        createdTitle: null,
      });
      continue;
    }

    let createdBookmarkId: number | null = null;
    if (apply) {
      createdBookmarkId = insertBookmark(db, {
        title: inferredTitle,
        url: pageMeta.finalUrl,
        description: source.description?.trim() || '历史 RSS / 独立博客源',
      });
      attachToCollection(db, createdBookmarkId, collectionInfo.id);
    }

    const syntheticBookmarkId = createdBookmarkId ?? -(sourceEvaluations.length + 1);
    mutableBookmarks.push(
      toBookmarkInfo({
        id: syntheticBookmarkId,
        title: inferredTitle,
        url: pageMeta.finalUrl,
        domain: new URL(normalizeUrl(pageMeta.finalUrl)).hostname.toLowerCase(),
        topic: null,
        description: source.description?.trim() || '历史 RSS / 独立博客源',
        deleted_at: null,
        tag_names: null,
        collection_names: collectionInfo.name,
      }),
    );
    if (createdBookmarkId) {
      bloggerCandidateIds.add(createdBookmarkId);
    }
    sourceEvaluations.push({
      label: source.label,
      inputUrl: source.url,
      canonicalUrl,
      existingBookmarkId: null,
      existingBookmarkTitle: null,
      include: true,
      reason,
      createdBookmarkId,
      createdTitle: inferredTitle,
    });
  }

  const bloggerIdsToAdd = [...bloggerCandidateIds].filter((id) => !currentBloggerCollectionIds.has(id));
  const bloggerIdsToRemove = [...currentBloggerCollectionIds].filter((id) => !bloggerCandidateIds.has(id));
  const correctionActions: CorrectionAction[] = [];
  if (apply) {
    const tx = db.transaction(() => {
      for (const plan of duplicateTagPlans) {
        mergeTag(db, plan);
        correctionActions.push({ type: 'merge-tag', detail: `${plan.from.name} → ${plan.to.name}（${plan.reason}）` });
      }
      for (const plan of topicSyncPlans) {
        syncTopic(db, plan);
        correctionActions.push({ type: 'topic-sync', detail: `#${plan.bookmarkId} ${plan.beforeTopic ?? '(none)'} → ${plan.afterTopic ?? '(none)'}：${plan.reason}` });
      }
      for (const bookmarkId of bloggerIdsToAdd) {
        attachToCollection(db, bookmarkId, collectionInfo.id);
      }
      for (const bookmarkId of bloggerIdsToRemove) {
        detachFromCollection(db, bookmarkId, collectionInfo.id);
      }
    });
    tx();
  }

  if (bloggerIdsToRemove.length) {
    correctionActions.push({
      type: 'blogger-collection-prune',
      detail: `从“${collectionInfo.name}”收藏夹移除 ${bloggerIdsToRemove.length} 个不再满足保守博主规则的条目`,
    });
  }

  const afterCollections = loadCollections(db);
  const afterTags = loadTags(db);
  const afterBookmarks = loadBookmarks(db);
  const afterBloggerCandidates = afterBookmarks
    .map((bookmark) => ({
      bookmarkId: bookmark.id,
      title: bookmark.title,
      url: bookmark.url,
      reason: classifyBloggerLike(bookmark, { explicitCanonicalUrls, explicitHosts }),
    }))
    .filter((item): item is BloggerCandidate => Boolean(item.reason));

  const report: Report = {
    generated_at: new Date().toISOString(),
    apply,
    blogger_rules: [
      '优先收录历史 RSS / 独立博客源与显式个人博客域名',
      '优先收录内容平台个人主页路径（如 YouTube @、Bilibili space、Medium @）',
      '仅收录根路径 / blog / notes / writing 等主页型 URL，排除文章详情页',
      '标题或描述命中 Blog / Notes / 作品集 / 个人网站等特征，且不含 docs / product / 平台等阻断词',
      '宁可少收，不把产品站、公司主页、文档站误归为博主',
    ],
    sql_checks: {
      active_bookmarks: "SELECT COUNT(*) AS count FROM bookmarks WHERE deleted_at IS NULL;",
      blogger_collection: `SELECT COUNT(*) AS count FROM bookmark_collections WHERE collection_id = ${collectionInfo.id};`,
      favicon_success: "SELECT COUNT(*) AS count FROM bookmarks WHERE deleted_at IS NULL AND favicon_path IS NOT NULL;",
      topic_mismatch: "SELECT COUNT(*) AS count FROM bookmarks b WHERE deleted_at IS NULL AND topic IS NOT NULL; -- 结合 bookmark_tags 由脚本校验一致性",
    },
    before: {
      active_bookmarks: beforeBookmarks.length,
      blogger_collection_count: currentBloggerCollectionIds.size,
      blogger_topic_mismatch_count: countTopicMismatches(beforeBookmarks),
      duplicate_tag_groups: duplicateTagPlans.length,
      top_collections: beforeCollections.slice(0, 10).map((item) => ({ id: item.id, name: item.name, bookmark_count: item.bookmark_count })),
      top_tags: beforeTags.slice(0, 10).map((item) => ({ id: item.id, name: item.name, bookmark_count: item.bookmark_count })),
    },
    after: {
      active_bookmarks: afterBookmarks.length,
      blogger_collection_count: countBloggerCollection(db, collectionInfo.id),
      blogger_topic_mismatch_count: countTopicMismatches(afterBookmarks),
      duplicate_tag_groups: findDuplicateTagPlans(afterTags).length,
    },
    blogger_collection: {
      id: collectionInfo.id,
      name: collectionInfo.name,
      created: collectionInfo.created,
      matched_bookmarks: afterBloggerCandidates.length,
      added_relations: bloggerIdsToAdd.length,
      removed_relations: bloggerIdsToRemove.length,
    },
    rss_sources: {
      total_considered: historySources.length,
      added: sourceEvaluations.filter((item) => item.createdBookmarkId !== null),
      already_present: sourceEvaluations.filter((item) => item.existingBookmarkId !== null),
      filtered_out: sourceEvaluations.filter((item) => !item.include),
    },
    blogger_samples: afterBloggerCandidates.slice(0, 20),
    corrections: {
      duplicate_tags_before: duplicateTagPlans,
      duplicate_tags_applied: apply ? duplicateTagPlans : [],
      topic_sync_before: topicSyncPlans,
      topic_sync_applied: apply ? topicSyncPlans : [],
      blogger_pruned_ids: bloggerIdsToRemove,
      actions: correctionActions,
    },
  };

  fs.writeFileSync(REPORT_JSON_PATH, JSON.stringify(report, null, 2));
  fs.writeFileSync(REPORT_MD_PATH, buildMarkdownReport(report));
  console.log(JSON.stringify(report, null, 2));
}

void main();
