import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { BookmarkList } from './components/bookmarks/BookmarkList';
import { BulkActionBar } from './components/bookmarks/BulkActionBar';
import { NewBookmarkDialog } from './components/bookmarks/NewBookmarkDialog';
import { CommandPalette } from './components/command/CommandPalette';
import { Sidebar } from './components/layout/Sidebar';
import { TabBar, type BookmarkTabKey } from './components/layout/TabBar';
import { Toolbar } from './components/layout/Toolbar';
import { Topbar } from './components/layout/Topbar';
import { Dialog, DialogContent } from './components/ui/dialog';
import { useBookmarkMutations, useBookmarks } from './hooks/useBookmarks';
import { useBookmarkSelection } from './hooks/useBookmarkSelection';
import { useCollectionMutations, useCollections } from './hooks/useCollections';
import { useStats } from './hooks/useStats';
import { useTags } from './hooks/useTags';
import { useTheme } from './hooks/useTheme';
import type { Bookmark, SortMode, ViewStyle } from './lib/api';

function useBookmarkFilters(activeTab: BookmarkTabKey, search: string, selectedTagSlug: string | null, selectedCollectionId: number | null, sort: SortMode) {
  return useMemo(() => {
    const base = {
      limit: 120,
      sort,
      q: search || undefined,
      tag: selectedTagSlug || undefined,
      collection: selectedCollectionId || undefined,
    };
    if (activeTab === 'trash') return { ...base, view: 'trash' as const };
    if (activeTab === 'favorite') return { ...base, favorite: true, view: 'all' as const };
    if (activeTab === 'dead') return { ...base, status: 'dead', view: 'all' as const };
    return { ...base, view: 'all' as const };
  }, [activeTab, search, selectedCollectionId, selectedTagSlug, sort]);
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<BookmarkTabKey>('all');
  const [commandOpen, setCommandOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | null>(null);
  const [selectedTagSlug, setSelectedTagSlug] = useState<string | null>(null);
  const [sort, setSort] = useState<SortMode>('default');
  const [viewStyle, setViewStyle] = useState<ViewStyle>('cards');

  const filters = useBookmarkFilters(activeTab, search, selectedTagSlug, selectedCollectionId, sort);
  const bookmarksQuery = useBookmarks(filters);
  const tagsQuery = useTags();
  const collectionsQuery = useCollections();
  const collectionMutations = useCollectionMutations();
  const statsQuery = useStats();
  const mutations = useBookmarkMutations();

  const bookmarks = bookmarksQuery.data?.items ?? [];
  const tags = tagsQuery.data?.items ?? [];
  const collections = collectionsQuery.data?.items ?? [];
  const total = bookmarksQuery.data?.total ?? 0;
  const isTrashMode = activeTab === 'trash';
  const { applySelection, canSelectAll, clearSelection, selectedBookmarkIds, selectedCount, selectedIds, selectAll, toggleSelection } = useBookmarkSelection(bookmarks);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((current) => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleMutation = async (action: () => Promise<unknown>, successMessage: string) => {
    try {
      await action();
      toast.success(successMessage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败');
    }
  };

  const ensureCollectionByName = async (name: string) => {
    const normalizedName = name.trim();
    const existed = collections.find((collection) => collection.name.trim() === normalizedName);
    if (existed) return existed.id;

    const refreshed = await collectionsQuery.refetch();
    const refreshedMatch = refreshed.data?.items.find((collection) => collection.name.trim() === normalizedName);
    if (refreshedMatch) return refreshedMatch.id;

    const created = await collectionMutations.createCollection.mutateAsync({
      name: normalizedName,
      description: normalizedName === '博主' ? '个人博客、作者主页与内容创作者主页' : undefined,
      icon: normalizedName === '博主' ? '🧑‍💻' : undefined,
    });

    return created.id;
  };

  const handleCreateBookmark = async (payload: {
    url: string;
    title?: string;
    description?: string;
    tags?: string[];
    joinBloggerCollection?: boolean;
  }) => {
    const created = await mutations.createBookmark.mutateAsync({
      url: payload.url,
      title: payload.title,
      description: payload.description,
      tags: payload.tags,
    });

    if (!payload.joinBloggerCollection) {
      return created;
    }

    try {
      const collectionId = await ensureCollectionByName('博主');
      await mutations.batchBookmarks.mutateAsync({
        ids: [created.id],
        action: 'moveCollection',
        payload: { collection_id: collectionId },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误';
      toast.warning(`书签已创建，但加入「博主」收藏夹失败：${message}`);
    }

    return created;
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Topbar
        searchLabel={search ? `搜索：${search}` : '搜索书签、标签、收藏夹或执行命令'}
        theme={theme}
        viewStyle={viewStyle}
        onCreate={() => setDialogOpen(true)}
        onOpenPalette={() => setCommandOpen(true)}
        onOpenSidebar={() => setMobileSidebarOpen(true)}
        onToggleTheme={toggleTheme}
        onViewStyleChange={setViewStyle}
      />

      <div className="mx-auto grid max-w-[1800px] gap-6 px-4 py-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:px-6">
        <aside className="hidden overflow-hidden rounded-[28px] border border-border/70 bg-card/60 shadow-surface lg:block">
          <Sidebar
            collections={collections}
            selectedCollectionId={selectedCollectionId}
            selectedTagSlug={selectedTagSlug}
            stats={statsQuery.data}
            tags={tags}
            onSelectCollection={setSelectedCollectionId}
            onSelectTag={setSelectedTagSlug}
          />
        </aside>

        <main className="space-y-4">
          <TabBar
            activeTab={activeTab}
            collections={collections}
            featuredTags={tags.slice(0, 5)}
            selectedCollectionId={selectedCollectionId}
            selectedTagSlug={selectedTagSlug}
            onSelectCollection={setSelectedCollectionId}
            onSelectTag={setSelectedTagSlug}
            onTabChange={setActiveTab}
          />
          <Toolbar
            canSelectAll={canSelectAll}
            selectedCount={selectedCount}
            sort={sort}
            total={total}
            viewStyle={viewStyle}
            onClearFilters={() => {
              setActiveTab('all');
              setSearch('');
              setSelectedTagSlug(null);
              setSelectedCollectionId(null);
              setSort('default');
            }}
            onClearSelection={clearSelection}
            onSelectAll={selectAll}
            onSortChange={setSort}
            onViewStyleChange={setViewStyle}
          />
          <BookmarkList
            bookmarks={bookmarks}
            collections={collections}
            emptyDescription={isTrashMode ? '回收站是空的，删除的书签会在这里出现。' : '还没有符合当前筛选条件的书签，试试新建一个。'}
            emptyTitle={isTrashMode ? '回收站空空如也' : '暂无书签结果'}
            isLoading={bookmarksQuery.isLoading}
            selectedIds={selectedIds}
            viewStyle={viewStyle}
            onAddTag={(bookmark) => {
              const tag = window.prompt(`为「${bookmark.title}」添加标签`);
              if (!tag?.trim()) return;
              void handleMutation(() => mutations.addBookmarkTag.mutateAsync({ id: bookmark.id, payload: { tag } }), '标签已添加');
            }}
            onCreate={() => setDialogOpen(true)}
            onDelete={(bookmark) => {
              void handleMutation(() => mutations.deleteBookmark.mutateAsync(bookmark.id), '书签已移入回收站');
            }}
            onDragSelect={(ids, mode) => {
              applySelection(ids, { mode });
            }}
            onMoveCollection={(bookmark, collectionId) => {
              void handleMutation(
                () => mutations.batchBookmarks.mutateAsync({ ids: [bookmark.id], action: 'moveCollection', payload: { collection_id: collectionId } }),
                '已加入收藏夹',
              );
            }}
            onRestore={(bookmark) => {
              void handleMutation(() => mutations.restoreBookmark.mutateAsync(bookmark.id), '书签已恢复');
            }}
            onToggleSelect={(id, checked, meta) => {
              toggleSelection(id, checked, meta);
            }}
            onUpdate={(id, payload) => {
              void handleMutation(() => mutations.updateBookmark.mutateAsync({ id, payload }), '书签已更新');
            }}
          />
        </main>
      </div>

      <BulkActionBar
        count={selectedCount}
        trashMode={isTrashMode}
        onAddTag={() => {
          const tag = window.prompt('输入批量添加的标签');
          if (!tag?.trim()) return;
          void handleMutation(() => mutations.batchBookmarks.mutateAsync({ ids: selectedBookmarkIds, action: 'addTag', payload: { tag } }), '批量打标完成');
        }}
        onClear={clearSelection}
        onDelete={() => {
          void handleMutation(() => mutations.batchBookmarks.mutateAsync({ ids: selectedBookmarkIds, action: 'delete' }), '批量删除完成');
        }}
        onMoveCollection={() => {
          const hint = collections.map((item) => `${item.id}:${item.name}`).join(' / ');
          const value = window.prompt(`输入收藏夹 ID（${hint || '暂无收藏夹'}）`);
          if (!value) return;
          const collectionId = Number(value);
          if (!Number.isInteger(collectionId) || collectionId <= 0) {
            toast.error('请输入合法的收藏夹 ID');
            return;
          }
          void handleMutation(
            () => mutations.batchBookmarks.mutateAsync({ ids: selectedBookmarkIds, action: 'moveCollection', payload: { collection_id: collectionId } }),
            '批量移入收藏夹完成',
          );
        }}
        onRestore={() => {
          void handleMutation(() => mutations.batchBookmarks.mutateAsync({ ids: selectedBookmarkIds, action: 'restore' }), '批量恢复完成');
        }}
      />

      <NewBookmarkDialog
        open={dialogOpen}
        submitting={mutations.createBookmark.isPending || mutations.batchBookmarks.isPending || collectionMutations.createCollection.isPending}
        onOpenChange={setDialogOpen}
        onSubmit={async (payload) => {
          try {
            await handleCreateBookmark(payload);
            toast.success('书签已创建');
          } catch (error) {
            toast.error(error instanceof Error ? error.message : '操作失败');
            throw error;
          }
        }}
      />

      <Dialog open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <DialogContent className="h-[80vh] max-w-sm p-0 lg:hidden">
          <Sidebar
            collections={collections}
            selectedCollectionId={selectedCollectionId}
            selectedTagSlug={selectedTagSlug}
            stats={statsQuery.data}
            tags={tags}
            onSelectCollection={(id) => {
              setSelectedCollectionId(id);
              setMobileSidebarOpen(false);
            }}
            onSelectTag={(slug) => {
              setSelectedTagSlug(slug);
              setMobileSidebarOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>

      <CommandPalette
        bookmarks={bookmarks}
        collections={collections}
        currentSearch={search}
        currentView={viewStyle}
        open={commandOpen}
        theme={theme}
        tags={tags}
        onClose={() => setCommandOpen(false)}
        onCreate={() => setDialogOpen(true)}
        onExport={() => {
          const blob = new Blob([JSON.stringify(bookmarks, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = 'bookmarks-v5-export.json';
          anchor.click();
          URL.revokeObjectURL(url);
        }}
        onOpenBookmark={(bookmark: Bookmark) => window.open(bookmark.url, '_blank', 'noopener,noreferrer')}
        onSearch={setSearch}
        onSelectCollection={setSelectedCollectionId}
        onSelectTag={setSelectedTagSlug}
        onSetView={setViewStyle}
        onToggleTheme={toggleTheme}
      />
    </div>
  );
}
