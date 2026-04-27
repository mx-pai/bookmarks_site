import { MoreHorizontal } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';

import type { Bookmark, Collection } from '../../lib/api';
import { LetterAvatar, extractDomain } from './LetterAvatar';
import { Checkbox } from '../ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';

type BookmarkCompactProps = {
  bookmark: Bookmark;
  collections: Collection[];
  selected: boolean;
  onAddTag: (bookmark: Bookmark) => void;
  onDelete: (bookmark: Bookmark) => void;
  onMoveCollection: (bookmark: Bookmark, collectionId: number) => void;
  onRestore: (bookmark: Bookmark) => void;
  onToggleSelect: (id: number, checked: boolean, meta?: { shiftKey?: boolean }) => void;
  onUpdate: (id: number, payload: Partial<Pick<Bookmark, 'title' | 'description' | 'note' | 'status' | 'is_favorite'>>) => void;
};

export const BookmarkCompact = memo(function BookmarkCompact({ bookmark, collections, selected, onAddTag, onDelete, onMoveCollection, onRestore, onToggleSelect, onUpdate }: BookmarkCompactProps) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(bookmark.title);
  const [iconError, setIconError] = useState(false);
  const checkboxShiftKeyRef = useRef(false);
  const avatarDomain = bookmark.domain || extractDomain(bookmark.url);

  useEffect(() => {
    setIconError(false);
  }, [bookmark.id, bookmark.favicon_path]);

  const saveTitle = () => {
    const next = draftTitle.trim();
    setEditing(false);
    if (next && next !== bookmark.title) {
      onUpdate(bookmark.id, { title: next });
    } else {
      setDraftTitle(bookmark.title);
    }
  };

  return (
    <TooltipProvider>
      <div
        data-bookmark-selection-id={bookmark.id}
        className={`grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3 py-2 text-sm transition hover:border-primary/30 data-[selection-preview=true]:border-primary/35 data-[selection-preview=true]:bg-primary/[0.03] ${
          selected ? 'border-primary/70 bg-primary/5' : 'border-border/60 bg-card'
        }`}
      >
        <Checkbox
          checked={selected}
          onClick={(event) => {
            checkboxShiftKeyRef.current = event.shiftKey;
          }}
          onCheckedChange={(checked) => {
            onToggleSelect(bookmark.id, checked === true, { shiftKey: checkboxShiftKeyRef.current });
            checkboxShiftKeyRef.current = false;
          }}
        />
        <div className="flex h-7 w-7 items-center justify-center">
          {iconError ? (
            <LetterAvatar domain={avatarDomain} size={28} />
          ) : (
            <img
              src={`/api/favicon/${bookmark.id}`}
              alt=""
              loading="lazy"
              decoding="async"
              width={28}
              height={28}
              className="h-7 w-7 rounded-lg border border-border bg-background p-1.5 object-contain"
              onError={() => setIconError(true)}
            />
          )}
        </div>
        <div className="min-w-0">
          {editing ? (
            <Input
              autoFocus
              value={draftTitle}
              onBlur={saveTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveTitle();
                if (event.key === 'Escape') {
                  setDraftTitle(bookmark.title);
                  setEditing(false);
                }
              }}
            />
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="flex max-w-full items-center gap-2 text-left" onDoubleClick={() => setEditing(true)}>
                  <span className="line-clamp-1 font-medium">{bookmark.title}</span>
                  <span className="truncate text-muted-foreground">{bookmark.domain || bookmark.url}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-sm text-left text-xs">{bookmark.description || '暂无描述'}</TooltipContent>
            </Tooltip>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="rounded-lg border border-border p-2">
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onAddTag(bookmark)}>打标</DropdownMenuItem>
            {bookmark.deleted_at ? (
              <DropdownMenuItem onClick={() => onRestore(bookmark)}>恢复</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => onDelete(bookmark)}>删除</DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>加入收藏夹</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {collections.map((collection) => (
                  <DropdownMenuItem key={collection.id} onClick={() => onMoveCollection(bookmark, collection.id)}>
                    {collection.icon || '📁'} {collection.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </TooltipProvider>
  );
});
