import { getDb, initDbAndSeedIfNeeded, type BookmarkRow } from '../src/db';
import { refreshBookmarkFavicon } from '../src/routes/favicon';

async function main() {
  initDbAndSeedIfNeeded();
  const db = getDb();

  const rows = db
    .prepare('SELECT id, url, favicon_path FROM bookmarks WHERE deleted_at IS NULL')
    .all() as Array<Pick<BookmarkRow, 'id' | 'url' | 'favicon_path'>>;

  let processed = 0;
  let refreshed = 0;

  for (const row of rows) {
    processed += 1;
    if (row.favicon_path) continue;

    try {
      const result = await refreshBookmarkFavicon({ id: row.id, url: row.url });
      if (result) refreshed += 1;
    } catch (err) {
      console.error(`Failed to fetch favicon for bookmark ${row.id} (${row.url})`, err);
    }

    // 轻微节流，避免对目标站点造成压力
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  console.log(`Backfill favicons completed. processed=${processed}, refreshed=${refreshed}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
