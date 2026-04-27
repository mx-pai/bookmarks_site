import { useEffect, useMemo, useState } from 'react';

type SelectionToggleMeta = {
  shiftKey?: boolean;
};

type SelectionApplyMeta = {
  mode?: 'append' | 'replace';
};

type BookmarkLike = {
  id: number;
};

export function useBookmarkSelection(bookmarks: BookmarkLike[]) {
  const bookmarkIds = useMemo(() => bookmarks.map((bookmark) => bookmark.id), [bookmarks]);
  const bookmarkIdSet = useMemo(() => new Set(bookmarkIds), [bookmarkIds]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [anchorId, setAnchorId] = useState<number | null>(null);

  useEffect(() => {
    setSelectedIds((current) => new Set([...current].filter((id) => bookmarkIdSet.has(id))));
    setAnchorId((current) => (current !== null && bookmarkIdSet.has(current) ? current : null));
  }, [bookmarkIdSet]);

  const toggleSelection = (id: number, checked: boolean, meta?: SelectionToggleMeta) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      const currentIndex = bookmarkIds.indexOf(id);
      const anchorIndex = anchorId === null ? -1 : bookmarkIds.indexOf(anchorId);
      const shouldSelectRange = meta?.shiftKey && currentIndex >= 0 && anchorIndex >= 0;

      if (shouldSelectRange) {
        const start = Math.min(anchorIndex, currentIndex);
        const end = Math.max(anchorIndex, currentIndex);
        for (let index = start; index <= end; index += 1) {
          const bookmarkId = bookmarkIds[index];
          if (checked) next.add(bookmarkId);
          else next.delete(bookmarkId);
        }
      } else if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }

      return next;
    });
    setAnchorId(id);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setAnchorId(null);
  };

  const applySelection = (ids: number[], meta?: SelectionApplyMeta) => {
    const mode = meta?.mode ?? 'replace';
    const requestedIds = new Set(ids.filter((id) => bookmarkIdSet.has(id)));
    const orderedIds = bookmarkIds.filter((id) => requestedIds.has(id));

    setSelectedIds((current) => {
      const next = mode === 'append' ? new Set(current) : new Set<number>();
      orderedIds.forEach((id) => next.add(id));
      return next;
    });
    setAnchorId((current) => {
      if (orderedIds.length) {
        return orderedIds.at(-1) ?? null;
      }
      return mode === 'append' ? current : null;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(bookmarkIds));
    setAnchorId(bookmarkIds.at(-1) ?? null);
  };

  return {
    applySelection,
    canSelectAll: bookmarkIds.length > 0,
    clearSelection,
    selectedBookmarkIds: [...selectedIds],
    selectedCount: selectedIds.size,
    selectedIds,
    selectAll,
    toggleSelection,
  };
}
