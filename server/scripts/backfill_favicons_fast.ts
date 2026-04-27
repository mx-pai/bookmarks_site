/**
 * Faster favicon backfill: concurrent 8 workers, no artificial throttle.
 * Different domains in parallel won't hit single-site rate limits.
 */
import { getDb, initDbAndSeedIfNeeded, type BookmarkRow } from '../src/db';
import { refreshBookmarkFavicon } from '../src/routes/favicon';

const CONCURRENCY = 8;

async function worker(
  queue: Array<Pick<BookmarkRow, 'id' | 'url'>>,
  counter: { done: number; ok: number; total: number },
) {
  while (queue.length > 0) {
    const row = queue.shift();
    if (!row) break;
    try {
      const result = await refreshBookmarkFavicon({ id: row.id, url: row.url });
      counter.done += 1;
      if (result) counter.ok += 1;
    } catch (err) {
      counter.done += 1;
      console.error(`[FAIL id=${row.id}] ${row.url}:`, (err as Error).message);
    }
    if (counter.done % 20 === 0) {
      console.log(`progress: done=${counter.done}/${counter.total}, ok=${counter.ok}`);
    }
  }
}

async function main() {
  initDbAndSeedIfNeeded();
  const db = getDb();

  const rows = db
    .prepare(
      'SELECT id, url FROM bookmarks WHERE deleted_at IS NULL AND favicon_path IS NULL',
    )
    .all() as Array<Pick<BookmarkRow, 'id' | 'url'>>;

  console.log(`Pending: ${rows.length} bookmarks need favicon backfill.`);

  const queue = [...rows];
  const counter = { done: 0, ok: 0, total: rows.length };

  const workers = Array.from({ length: CONCURRENCY }, () => worker(queue, counter));
  await Promise.all(workers);

  console.log(`Done. processed=${counter.done}, refreshed=${counter.ok}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
