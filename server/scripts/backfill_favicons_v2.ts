import { getDb, initDbAndSeedIfNeeded, type BookmarkRow } from '../src/db';
import { refreshBookmarkFaviconDetailed, type FaviconSource } from '../src/utils/favicon';

const CONCURRENCY = 8;

type WorkItem = Pick<BookmarkRow, 'id' | 'url'>;

type Counter = {
  bySource: Partial<Record<FaviconSource, number>>;
  done: number;
  failed: number;
  skippedDomainCacheHits: number;
  success: number;
  total: number;
};

async function worker(queue: WorkItem[], counter: Counter) {
  while (queue.length > 0) {
    const row = queue.shift();
    if (!row) break;

    try {
      const result = await refreshBookmarkFaviconDetailed({ id: row.id, url: row.url });
      counter.done += 1;
      if (result.status === 'success') {
        counter.success += 1;
        counter.bySource[result.source] = (counter.bySource[result.source] ?? 0) + 1;
        if (result.usedDomainCache) {
          counter.skippedDomainCacheHits += 1;
        }
      } else {
        counter.failed += 1;
      }
    } catch (error) {
      counter.done += 1;
      counter.failed += 1;
      console.error(`[FAIL id=${row.id}] ${row.url}:`, error instanceof Error ? error.message : error);
    }

    if (counter.done % 25 === 0 || counter.done === counter.total) {
      console.log(
        `progress: done=${counter.done}/${counter.total}, success=${counter.success}, failed=${counter.failed}, cache_hits=${counter.skippedDomainCacheHits}`,
      );
    }
  }
}

async function main() {
  initDbAndSeedIfNeeded();
  const db = getDb();
  const rows = db
    .prepare('SELECT id, url FROM bookmarks WHERE deleted_at IS NULL ORDER BY id ASC')
    .all() as WorkItem[];

  const queue = [...rows];
  const counter: Counter = {
    bySource: {},
    done: 0,
    failed: 0,
    skippedDomainCacheHits: 0,
    success: 0,
    total: rows.length,
  };
  const startedAt = Date.now();

  console.log(`Starting favicon backfill v2. total=${rows.length}, concurrency=${CONCURRENCY}`);

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(queue, counter)));

  const durationMs = Date.now() - startedAt;
  console.log(`total=${counter.total}, success=${counter.success}, failed=${counter.failed}`);
  console.log(`by_source=${JSON.stringify(counter.bySource)}`);
  console.log(`skipped_domain_cache_hits=${counter.skippedDomainCacheHits}`);
  console.log(`duration_ms=${durationMs}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
