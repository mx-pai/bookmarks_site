import { BarChart3, FolderTree, Hash, Sparkles } from 'lucide-react';

import type { Collection, StatsResponse, Tag } from '../../lib/api';
import { cn } from '../../lib/cn';
import { Badge } from '../ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ScrollArea } from '../ui/scroll-area';

type SidebarProps = {
  collections: Collection[];
  selectedCollectionId: number | null;
  selectedTagSlug: string | null;
  stats?: StatsResponse;
  tags: Tag[];
  onSelectCollection: (id: number | null) => void;
  onSelectTag: (slug: string | null) => void;
};

export function Sidebar({
  collections,
  selectedCollectionId,
  selectedTagSlug,
  stats,
  tags,
  onSelectCollection,
  onSelectTag,
}: SidebarProps) {
  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <Card className="overflow-hidden bg-grid">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Hash className="h-4 w-4 text-primary" />
            标签云
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition',
                selectedTagSlug === null ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background hover:border-primary/40',
              )}
              onClick={() => onSelectTag(null)}
            >
              全部标签
            </button>
            {tags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                className={cn(
                  'rounded-full border px-3 py-1 text-xs transition hover:border-primary/40',
                  selectedTagSlug === tag.slug ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background',
                )}
                onClick={() => onSelectTag(tag.slug)}
              >
                {tag.name}
                <span className="ml-1 text-muted-foreground">{tag.bookmark_count}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="min-h-0 flex-1">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <FolderTree className="h-4 w-4 text-primary" />
            收藏夹
          </CardTitle>
        </CardHeader>
        <CardContent className="min-h-0 pt-0">
          <ScrollArea className="h-[280px] pr-3">
            <div className="space-y-1">
              <button
                type="button"
                className={cn(
                  'flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm transition',
                  selectedCollectionId === null ? 'bg-primary/10 text-primary' : 'hover:bg-muted',
                )}
                onClick={() => onSelectCollection(null)}
              >
                <span>全部收藏夹</span>
                <Badge variant="muted">{collections.length}</Badge>
              </button>
              {collections.map((collection) => (
                <button
                  key={collection.id}
                  type="button"
                  className={cn(
                    'flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition hover:bg-muted',
                    selectedCollectionId === collection.id && 'bg-primary/10 text-primary',
                  )}
                  onClick={() => onSelectCollection(collection.id)}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span>{collection.icon || '📁'}</span>
                    <span className="truncate">{collection.name}</span>
                  </span>
                  <Badge variant="outline">{collection.bookmark_count}</Badge>
                </button>
              ))}
            </div>
          </ScrollArea>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <BarChart3 className="h-4 w-4 text-primary" />
            统计卡片
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-border bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">总书签</p>
              <p className="mt-1 text-2xl font-semibold">{stats?.total ?? 0}</p>
            </div>
            <div className="rounded-2xl border border-border bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">标签数</p>
              <p className="mt-1 text-2xl font-semibold">{tags.length}</p>
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-muted/40 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
              <Sparkles className="h-4 w-4 text-primary" />
              热门状态
            </div>
            <div className="space-y-2 text-sm">
              {stats?.byStatus.slice(0, 3).map((item) => (
                <div key={item.key} className="flex items-center justify-between">
                  <span className="text-muted-foreground">{item.key}</span>
                  <span className="font-medium">{item.count}</span>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
