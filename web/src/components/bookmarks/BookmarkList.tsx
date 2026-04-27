import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

import type { Bookmark, Collection } from '../../lib/api';
import { useDragSelection } from '../../hooks/useDragSelection';
import type { BookmarkUpdatePayload } from './NewBookmarkDialog';
import { BookmarkCard } from './BookmarkCard';
import { BookmarkCompact } from './BookmarkCompact';
import { BookmarkRow } from './BookmarkRow';
import { Skeleton } from '../ui/skeleton';

const emptyIllustration = (
  <svg viewBox="0 0 320 180" className="mx-auto h-40 w-64 text-muted-foreground/40">
    <rect x="44" y="24" width="232" height="132" rx="24" fill="currentColor" opacity="0.08" />
    <rect x="76" y="56" width="168" height="14" rx="7" fill="currentColor" opacity="0.18" />
    <rect x="76" y="84" width="112" height="12" rx="6" fill="currentColor" opacity="0.18" />
    <circle cx="96" cy="122" r="16" fill="currentColor" opacity="0.18" />
    <rect x="124" y="112" width="92" height="20" rx="10" fill="currentColor" opacity="0.18" />
  </svg>
);

type BookmarkListProps = {
  bookmarks: Bookmark[];
  collections: Collection[];
  emptyDescription: string;
  emptyTitle: string;
  isLoading: boolean;
  selectedIds: Set<number>;
  viewStyle: 'cards' | 'list' | 'compact';
  onAddTag: (bookmark: Bookmark) => void;
  onCreate: () => void;
  onDelete: (bookmark: Bookmark) => void;
  onDragSelect: (ids: number[], mode: 'append' | 'replace') => void;
  onMoveCollection: (bookmark: Bookmark, collectionId: number) => void;
  onRestore: (bookmark: Bookmark) => void;
  onToggleSelect: (id: number, checked: boolean, meta?: { shiftKey?: boolean }) => void;
  onUpdate: (id: number, payload: BookmarkUpdatePayload) => void;
};

type DragOverlayProps = {
  hitCount: number;
  selectionRect: {
    left: number;
    top: number;
    width: number;
    height: number;
  } | null;
};

function DragSelectionOverlay({ hitCount, selectionRect }: DragOverlayProps) {
  if (!selectionRect) {
    return null;
  }

  return (
    <>
      <div
        className="pointer-events-none absolute z-10 rounded-2xl border border-primary/60 bg-primary/10 shadow-[0_0_0_1px_rgba(0,0,0,0.02)]"
        style={{
          left: selectionRect.left,
          top: selectionRect.top,
          width: selectionRect.width,
          height: selectionRect.height,
        }}
      />
      <div
        className="pointer-events-none absolute z-20 rounded-full border border-border/70 bg-background/96 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur"
        style={{
          left: selectionRect.left + Math.min(selectionRect.width, 12),
          top: Math.max(selectionRect.top - 36, 8),
        }}
      >
        已选 {hitCount} 项
      </div>
    </>
  );
}

export function BookmarkList({
  bookmarks,
  collections,
  emptyDescription,
  emptyTitle,
  isLoading,
  selectedIds,
  viewStyle,
  onAddTag,
  onCreate,
  onDelete,
  onDragSelect,
  onMoveCollection,
  onRestore,
  onToggleSelect,
  onUpdate,
}: BookmarkListProps) {
  const cardSelectionRef = useRef<HTMLDivElement | null>(null);
  const compactSelectionRef = useRef<HTMLDivElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);

  const cardDragSelection = useDragSelection({
    containerRef: cardSelectionRef,
    enabled: viewStyle === 'cards',
    itemSelector: '[data-bookmark-selection-id]',
    onSelectionChange: onDragSelect,
  });

  const compactDragSelection = useDragSelection({
    containerRef: compactSelectionRef,
    enabled: viewStyle === 'compact',
    itemSelector: '[data-bookmark-selection-id]',
    onSelectionChange: onDragSelect,
    selectionBehavior: 'full-width',
    startTargetSelector: '[data-selection-drag-handle="true"]',
  });

  const rowVirtualizer = useVirtualizer({
    count: viewStyle === 'list' ? bookmarks.length : 0,
    getScrollElement: () => listContainerRef.current,
    estimateSize: () => 80,
    overscan: 8,
  });

  if (isLoading) {
    return (
      <div className={viewStyle === 'cards' ? 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4' : 'space-y-3'}>
        {Array.from({ length: viewStyle === 'cards' ? 8 : 6 }).map((_, index) => (
          <div key={`bookmark-skeleton-${viewStyle}-${index + 1}`} className="rounded-2xl border border-border/70 bg-card p-4">
            <Skeleton className="mb-4 h-10 w-10 rounded-xl" />
            <Skeleton className="mb-2 h-4 w-3/4" />
            <Skeleton className="mb-4 h-4 w-1/2" />
            <Skeleton className="mb-2 h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  if (!bookmarks.length) {
    return (
      <div className="rounded-[32px] border border-dashed border-border bg-card/70 px-6 py-14 text-center">
        {emptyIllustration}
        <h3 className="mt-4 text-xl font-semibold tracking-tight">{emptyTitle}</h3>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">{emptyDescription}</p>
        <button
          type="button"
          className="mt-6 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          onClick={onCreate}
        >
          立即新建书签
        </button>
      </div>
    );
  }

  if (viewStyle === 'cards') {
    return (
      <div
        ref={cardSelectionRef}
        className={`relative ${cardDragSelection.isDragging ? 'cursor-crosshair' : ''}`}
        onMouseDown={cardDragSelection.onMouseDown}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {bookmarks.map((bookmark) => (
            <BookmarkCard
              key={bookmark.id}
              bookmark={bookmark}
              collections={collections}
              selected={selectedIds.has(bookmark.id)}
              onAddTag={onAddTag}
              onDelete={onDelete}
              onMoveCollection={onMoveCollection}
              onRestore={onRestore}
              onToggleSelect={onToggleSelect}
              onUpdate={onUpdate}
            />
          ))}
        </div>
        <DragSelectionOverlay hitCount={cardDragSelection.hitCount} selectionRect={cardDragSelection.selectionRect} />
      </div>
    );
  }

  if (viewStyle === 'compact') {
    return (
      <div
        ref={compactSelectionRef}
        className={`relative pl-5 ${compactDragSelection.isDragging ? 'cursor-crosshair' : ''}`}
        onMouseDown={compactDragSelection.onMouseDown}
      >
        <div
          aria-hidden="true"
          data-selection-drag-handle="true"
          className="absolute inset-y-0 left-0 z-0 w-4 rounded-full"
        >
          <div className="absolute inset-y-2 left-2 w-px rounded-full bg-border/70" />
        </div>
        <div className="space-y-2">
          {bookmarks.map((bookmark) => (
            <BookmarkCompact
              key={bookmark.id}
              bookmark={bookmark}
              collections={collections}
              selected={selectedIds.has(bookmark.id)}
              onAddTag={onAddTag}
              onDelete={onDelete}
              onMoveCollection={onMoveCollection}
              onRestore={onRestore}
              onToggleSelect={onToggleSelect}
              onUpdate={onUpdate}
            />
          ))}
        </div>
        <DragSelectionOverlay hitCount={compactDragSelection.hitCount} selectionRect={compactDragSelection.selectionRect} />
      </div>
    );
  }

  if (viewStyle === 'list') {
    return (
      <div ref={listContainerRef} className="max-h-[calc(100vh-260px)] overflow-auto">
        <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const bookmark = bookmarks[virtualRow.index];
            return (
              <div
                key={bookmark.id}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                  paddingBottom: 12,
                }}
              >
                <BookmarkRow
                  bookmark={bookmark}
                  collections={collections}
                  selected={selectedIds.has(bookmark.id)}
                  onAddTag={onAddTag}
                  onDelete={onDelete}
                  onMoveCollection={onMoveCollection}
                  onRestore={onRestore}
                  onToggleSelect={onToggleSelect}
                  onUpdate={onUpdate}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 overflow-x-auto">
      {bookmarks.map((bookmark) => (
        <BookmarkRow
          key={bookmark.id}
          bookmark={bookmark}
          collections={collections}
          selected={selectedIds.has(bookmark.id)}
          onAddTag={onAddTag}
          onDelete={onDelete}
          onMoveCollection={onMoveCollection}
          onRestore={onRestore}
          onToggleSelect={onToggleSelect}
          onUpdate={onUpdate}
        />
      ))}
    </div>
  );
}
