import { ArchiveRestore, FolderPlus, Tag, Trash2, X } from 'lucide-react';

import { Button } from '../ui/button';

type BulkActionBarProps = {
  count: number;
  trashMode: boolean;
  onAddTag: () => void;
  onClear: () => void;
  onDelete: () => void;
  onMoveCollection: () => void;
  onRestore: () => void;
};

export function BulkActionBar({ count, trashMode, onAddTag, onClear, onDelete, onMoveCollection, onRestore }: BulkActionBarProps) {
  if (!count) return null;

  return (
    <div className="fixed bottom-6 left-1/2 z-40 flex w-[min(92vw,720px)] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-border bg-background/95 px-4 py-3 shadow-2xl backdrop-blur-xl">
      <div>
        <p className="text-sm font-medium">已选中 {count} 个书签</p>
        <p className="text-xs text-muted-foreground">支持全选当前结果、Shift 连选、批量删除、恢复、打标和移入收藏夹</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {trashMode ? (
          <Button variant="outline" size="sm" onClick={onRestore}>
            <ArchiveRestore className="h-4 w-4" />
            恢复
          </Button>
        ) : (
          <Button variant="destructive" size="sm" onClick={onDelete}>
            <Trash2 className="h-4 w-4" />
            批量删
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onAddTag}>
          <Tag className="h-4 w-4" />
          批量打标
        </Button>
        <Button variant="outline" size="sm" onClick={onMoveCollection}>
          <FolderPlus className="h-4 w-4" />
          移入收藏夹
        </Button>
        <Button variant="ghost" size="icon" onClick={onClear}>
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
