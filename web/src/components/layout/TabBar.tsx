import type { Collection, Tag } from '../../lib/api';
import { cn } from '../../lib/cn';

export type BookmarkTabKey = 'all' | 'favorite' | 'dead' | 'trash';

type TabBarProps = {
  activeTab: BookmarkTabKey;
  collections: Collection[];
  featuredTags: Tag[];
  selectedCollectionId: number | null;
  selectedTagSlug: string | null;
  onSelectCollection: (id: number | null) => void;
  onSelectTag: (slug: string | null) => void;
  onTabChange: (tab: BookmarkTabKey) => void;
};

const tabOptions: Array<{ key: BookmarkTabKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'favorite', label: '收藏' },
  { key: 'dead', label: '失效' },
  { key: 'trash', label: '回收站' },
];

export function TabBar({
  activeTab,
  collections,
  featuredTags,
  selectedCollectionId,
  selectedTagSlug,
  onSelectCollection,
  onSelectTag,
  onTabChange,
}: TabBarProps) {
  return (
    <div className="space-y-3 rounded-2xl border border-border/70 bg-card/70 p-4">
      <div className="flex flex-wrap gap-2">
        {tabOptions.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={cn(
              'rounded-full border px-4 py-2 text-sm transition',
              activeTab === tab.key ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40',
            )}
            onClick={() => onTabChange(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>热门标签</span>
        {featuredTags.map((tag) => (
          <button
            key={tag.id}
            type="button"
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition',
              selectedTagSlug === tag.slug ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40',
            )}
            onClick={() => onSelectTag(selectedTagSlug === tag.slug ? null : tag.slug)}
          >
            {tag.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>快捷收藏夹</span>
        {collections.slice(0, 5).map((collection) => (
          <button
            key={collection.id}
            type="button"
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition',
              selectedCollectionId === collection.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40',
            )}
            onClick={() => onSelectCollection(selectedCollectionId === collection.id ? null : collection.id)}
          >
            {collection.icon || '📁'} {collection.name}
          </button>
        ))}
      </div>
    </div>
  );
}
